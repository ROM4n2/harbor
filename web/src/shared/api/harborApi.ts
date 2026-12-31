import type {
  ArtworkCounts,
  ArtworkItem,
  ArtworkUpdatePayload,
  ArtworkVisibility,
  AuditLogItem,
  HarborUser,
  UploadLimits,
} from '@/shared/types/content';

export type ErrorClass = 'permanent' | 'retryable' | 'internal' | 'network';

export class HarborApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errorClass: ErrorClass;
  readonly retryAfterSeconds?: number;
  readonly requestId?: string;

  constructor(params: {
    message: string;
    status: number;
    code: string;
    errorClass: ErrorClass;
    retryAfterSeconds?: number;
    requestId?: string;
  }) {
    super(params.message);
    this.name = 'HarborApiError';
    this.status = params.status;
    this.code = params.code;
    this.errorClass = params.errorClass;
    this.retryAfterSeconds = params.retryAfterSeconds;
    this.requestId = params.requestId;
  }
}

interface RawErrorPayload {
  error?: {
    code?: string;
    message?: string;
    error_class?: ErrorClass;
    request_id?: string;
    retry_after_seconds?: number;
  };
}

interface RawArtwork {
  id: string;
  author_id?: string;
  title: string;
  description: string;
  category: string;
  year: number;
  visibility: ArtworkVisibility;
  tags?: string[];
  cover_url: string;
  thumb_url?: string;
  sort_order?: number;
  width?: number;
  height?: number;
  size_bytes?: number;
  created_at?: string;
  updated_at?: string;
}

function safeMediaUrl(value: string | undefined): string {
  if (!value) return '';
  const raw = value.trim();
  if (!raw || /[\s\\]/.test(raw)) return '';
  if (raw.startsWith('blob:') || raw.startsWith('data:image/')) return raw;

  try {
    const parsed = new URL(raw, window.location.href);
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === window.location.origin) {
      return raw;
    }
  } catch {
    return '';
  }
  return '';
}

function mapRawArtwork(raw: RawArtwork): ArtworkItem {
  return {
    id: raw.id,
    authorId: raw.author_id ? raw.author_id : undefined,
    title: raw.title,
    description: raw.description ?? '',
    category: raw.category || '未分类',
    year: raw.year || new Date().getUTCFullYear(),
    visibility: raw.visibility,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    coverUrl: safeMediaUrl(raw.cover_url),
    thumbUrl: safeMediaUrl(raw.thumb_url ?? raw.cover_url),
    sortOrder: raw.sort_order,
    width: raw.width,
    height: raw.height,
    sizeBytes: raw.size_bytes,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
  };
}

export function parseRetryAfterSeconds(headerValue: string | null, bodyRetry?: number): number | undefined {
  if (typeof bodyRetry === 'number' && Number.isFinite(bodyRetry) && bodyRetry > 0) {
    return Math.ceil(bodyRetry);
  }
  if (!headerValue) return undefined;
  const numeric = Number(headerValue.trim());
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.ceil(numeric);
  }
  return undefined;
}

export function toChineseErrorMessage(
  status: number,
  code: string,
  fallback: string,
  retryAfterSeconds?: number,
): string {
  switch (status) {
    case 400:
      return fallback ? `请求参数有误：${fallback}` : '请求参数有误，请检查填写内容';
    case 401:
      return '登录状态已失效或账号密码错误，请重新登录';
    case 403:
      return '当前账号无权执行该操作';
    case 404:
      return '目标作品或资源不存在';
    case 413:
      return '图片体积超出后端限制，请压缩后再试';
    case 415:
      return '仅支持 PNG、JPG、WebP 格式图片';
    case 429:
      return `尝试过于频繁，请 ${retryAfterSeconds ?? 60} 秒后再试`;
    case 503:
      return '后端服务暂不可用（数据库或缓存波动），请稍后重试';
    default:
      if (status >= 500) {
        return `服务端处理异常（${code || 'internal_error'}），请稍后重试`;
      }
      return fallback || '请求失败，请稍后重试';
  }
}

export async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: 'include',
      ...init,
    });
  } catch (err) {
    if (init.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw err;
    }
    throw new HarborApiError({
      message: '网络连接异常，请检查网络或服务状态后重试',
      status: 0,
      code: 'network_error',
      errorClass: 'network',
    });
  }

  if (!response.ok) {
    let payload: RawErrorPayload = {};
    try {
      payload = (await response.json()) as RawErrorPayload;
    } catch {
      payload = {};
    }
    const errInfo = payload.error ?? {};
    const code = errInfo.code ?? 'http_error';
    const retryAfterSeconds =
      response.status === 429
        ? parseRetryAfterSeconds(response.headers.get('Retry-After'), errInfo.retry_after_seconds) ?? 60
        : undefined;
    const errorClass: ErrorClass =
      errInfo.error_class ?? (response.status === 503 ? 'retryable' : response.status >= 500 ? 'internal' : 'permanent');

    throw new HarborApiError({
      message: toChineseErrorMessage(response.status, code, errInfo.message ?? '', retryAfterSeconds),
      status: response.status,
      code,
      errorClass,
      retryAfterSeconds,
      requestId: errInfo.request_id,
    });
  }

  return (await response.json()) as T;
}

export function validateUploadFile(file: File, limits: UploadLimits): string | null {
  if (file.size <= 0) {
    return '不能上传空文件，请选择有效的图片文件';
  }
  if (file.size > limits.max_upload_bytes) {
    const mb = (limits.max_upload_bytes / (1024 * 1024)).toFixed(limits.max_upload_bytes >= 1024 * 1024 ? 1 : 3);
    return `图片大小超出后端上限（最大 ${mb} MB / ${limits.max_upload_bytes} 字节）`;
  }
  const lowerName = file.name.toLowerCase();
  const extOk = limits.allowed_extensions.some((ext) => lowerName.endsWith(ext.toLowerCase()));
  const mimeOk = file.type ? limits.allowed_mime_types.includes(file.type.toLowerCase()) : false;
  if (!extOk || !mimeOk) {
    return `不支持的图片格式，仅支持 ${limits.allowed_extensions.join(' / ')}`;
  }
  return null;
}

export async function fetchMetaLimits(signal?: AbortSignal): Promise<UploadLimits> {
  return requestJson<UploadLimits>('/api/v1/meta/limits', { signal });
}

export async function fetchMe(signal?: AbortSignal): Promise<HarborUser | null> {
  try {
    const res = await requestJson<{ user: HarborUser }>('/api/v1/auth/me', { signal });
    return res.user;
  } catch (err) {
    if (err instanceof HarborApiError && err.status === 401) {
      return null;
    }
    throw err;
  }
}

export async function login(username: string, password: string): Promise<HarborUser> {
  const res = await requestJson<{ user: HarborUser }>('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return res.user;
}

export async function logout(): Promise<void> {
  await requestJson<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' });
}

export async function logoutAll(): Promise<void> {
  await requestJson<{ ok: boolean }>('/api/v1/auth/logout-all', { method: 'POST' });
}

export async function fetchPublicArtworks(
  signal?: AbortSignal,
): Promise<{ items: ArtworkItem[]; total: number }> {
  const res = await requestJson<{ items: RawArtwork[]; total: number }>('/api/v1/public/artworks', { signal });
  return {
    items: (res.items ?? []).map(mapRawArtwork),
    total: res.total ?? 0,
  };
}

export async function fetchSpaceArtworks(
  visibility?: ArtworkVisibility,
  signal?: AbortSignal,
): Promise<{ items: ArtworkItem[]; counts: ArtworkCounts }> {
  const query = visibility ? `?visibility=${encodeURIComponent(visibility)}` : '';
  const res = await requestJson<{ items: RawArtwork[]; counts: ArtworkCounts }>(`/api/v1/artworks${query}`, {
    signal,
  });
  return {
    items: (res.items ?? []).map(mapRawArtwork),
    counts: res.counts,
  };
}

export async function createArtwork(formData: FormData): Promise<ArtworkItem> {
  const res = await requestJson<{ item: RawArtwork }>('/api/v1/artworks', {
    method: 'POST',
    body: formData,
  });
  return mapRawArtwork(res.item);
}

export async function updateArtwork(id: string, patch: ArtworkUpdatePayload): Promise<ArtworkItem> {
  const res = await requestJson<{ item: RawArtwork }>(`/api/v1/artworks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return mapRawArtwork(res.item);
}

export async function deleteArtwork(id: string): Promise<string> {
  const res = await requestJson<{ deleted_id: string }>(`/api/v1/artworks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return res.deleted_id;
}

export async function fetchAuditLogs(
  limit = 50,
  offset = 0,
  signal?: AbortSignal,
): Promise<{ items: AuditLogItem[]; total: number; limit: number; offset: number }> {
  const res = await requestJson<{
    items: AuditLogItem[];
    total: number;
    limit?: number;
    offset?: number;
  }>(`/api/v1/audit-logs?limit=${limit}&offset=${offset}`, { signal });
  return {
    items: res.items ?? [],
    total: res.total ?? 0,
    limit: res.limit ?? limit,
    offset: res.offset ?? offset,
  };
}
