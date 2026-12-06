import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HarborApiError,
  fetchAuditLogs,
  fetchMe,
  fetchMetaLimits,
  fetchPublicArtworks,
  fetchSpaceArtworks,
  login,
  updateArtwork,
  validateUploadFile,
} from '@/shared/api/harborApi';
import { createHarborQueryClient } from '@/shared/query/queryClient';
import type { UploadLimits } from '@/shared/types/content';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('harborApi client, queryClient, and SSOT limits', () => {
  it('extracts Retry-After seconds from 429 response and maps 413/415/401/403/503 to readable Chinese errors', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 'rate_limited',
            message: 'too many attempts',
            error_class: 'permanent',
            request_id: 'req-429',
            retry_after_seconds: 42,
          },
        }),
        {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '42' },
        },
      ),
    );

    await expect(login('partner', 'bad')).rejects.toMatchObject({
      name: 'HarborApiError',
      status: 429,
      retryAfterSeconds: 42,
      errorClass: 'permanent',
    });

    const cases: Array<{ status: number; code: string; expectMsg: RegExp }> = [
      { status: 401, code: 'unauthorized', expectMsg: /登录|账号|失效/ },
      { status: 403, code: 'forbidden', expectMsg: /无权/ },
      { status: 413, code: 'payload_too_large', expectMsg: /超出|体积/ },
      { status: 415, code: 'unsupported_media_type', expectMsg: /PNG|JPG|WebP/i },
      { status: 503, code: 'service_unavailable', expectMsg: /暂不可用|重试/ },
    ];

    for (const tc of cases) {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: tc.code,
              message: 'raw',
              error_class: tc.status === 503 ? 'retryable' : 'permanent',
            },
          }),
          { status: tc.status, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      try {
        await fetchMetaLimits();
        expect.unreachable(`expected status ${tc.status} to throw`);
      } catch (err) {
        expect(err).toBeInstanceOf(HarborApiError);
        expect((err as HarborApiError).message).toMatch(tc.expectMsg);
      }
    }
  });

  it('validates upload files strictly using limits from /api/v1/meta/limits (no hardcoded cap)', () => {
    const customLimits: UploadLimits = {
      max_upload_bytes: 1024,
      allowed_mime_types: ['image/png', 'image/webp'],
      allowed_extensions: ['.png', '.webp'],
      thumb_max_dimension: 640,
    };

    const bigPng = new File([new Uint8Array(2048)], 'big.png', { type: 'image/png' });
    const sizeErr = validateUploadFile(bigPng, customLimits);
    expect(sizeErr).not.toBeNull();
    expect(sizeErr).toMatch(/上限|超出/);

    const badSvg = new File([new Uint8Array(256)], 'evil.svg', { type: 'image/svg+xml' });
    const typeErr = validateUploadFile(badSvg, customLimits);
    expect(typeErr).not.toBeNull();
    expect(typeErr).toMatch(/支持|格式/);

    const okWebp = new File([new Uint8Array(512)], 'good.webp', { type: 'image/webp' });
    expect(validateUploadFile(okWebp, customLimits)).toBeNull();
  });

  it('fetchMe returns null only on 401 and throws on 503 or network error', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 'unauthorized', error_class: 'permanent' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await expect(fetchMe()).resolves.toBeNull();

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 'redis_down', error_class: 'retryable' } }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await expect(fetchMe()).rejects.toMatchObject({ status: 503, errorClass: 'retryable' });

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await expect(fetchMe()).rejects.toMatchObject({ status: 0, errorClass: 'network' });
  });

  it('createHarborQueryClient forwards AbortSignal to queryFn callers', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [], total: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = createHarborQueryClient();
    await client.fetchQuery({
      queryKey: ['public-artworks'],
      queryFn: ({ signal }) => fetchPublicArtworks(signal),
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/public/artworks',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('rethrows AbortError instead of converting aborted fetches to network_error', async () => {
    const controller = new AbortController();
    const abortErr = new DOMException('Aborted', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(abortErr));
    controller.abort();

    await expect(fetchPublicArtworks(controller.signal)).rejects.toBe(abortErr);
  });

  it('rejects uploads when either extension or MIME type is missing or mismatched', () => {
    const limits: UploadLimits = {
      max_upload_bytes: 1024,
      allowed_mime_types: ['image/png', 'image/webp'],
      allowed_extensions: ['.png', '.webp'],
      thumb_max_dimension: 640,
    };

    const emptyMime = new File([new Uint8Array(128)], 'evil.png', { type: '' });
    expect(validateUploadFile(emptyMime, limits) ?? '').toMatch(/支持|格式/);

    const mismatchedMime = new File([new Uint8Array(128)], 'evil.png', { type: 'text/html' });
    expect(validateUploadFile(mismatchedMime, limits)).not.toBeNull();

    const okWebp = new File([new Uint8Array(128)], 'good.webp', { type: 'image/webp' });
    expect(validateUploadFile(okWebp, limits)).toBeNull();
  });

  it('maps only same-origin, blob, data:image, and relative media URLs', async () => {
    const base = {
      title: 'art',
      description: '',
      category: 'c',
      year: 2026,
      visibility: 'public' as const,
      tags: [],
    };
    const sameOriginUrl = `${window.location.origin}/media/public/b.webp`;
    const items = [
      { ...base, id: 'tracker', cover_url: 'https://tracker.example/pixel?id=victim', thumb_url: 'https://tracker.example/t' },
      { ...base, id: 'relative', cover_url: '/media/public/a.webp' },
      { ...base, id: 'blob', cover_url: 'blob:https://example.com/uuid' },
      { ...base, id: 'data', cover_url: 'data:image/webp;base64,AAAA' },
      { ...base, id: 'same-origin', cover_url: sameOriginUrl },
      { ...base, id: 'scheme-relative', cover_url: '//tracker.example/pixel' },
      { ...base, id: 'backslash-relative', cover_url: '/\\tracker.example/pixel' },
      { ...base, id: 'tab-relative', cover_url: '/\t/tracker.example/pixel' },
      { ...base, id: 'javascript', cover_url: 'javascript:alert(1)' },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ items, total: items.length }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const result = await fetchPublicArtworks();
    expect(result.items.map((item) => [item.id, item.coverUrl])).toEqual([
      ['tracker', ''],
      ['relative', '/media/public/a.webp'],
      ['blob', 'blob:https://example.com/uuid'],
      ['data', 'data:image/webp;base64,AAAA'],
      ['same-origin', sameOriginUrl],
      ['scheme-relative', ''],
      ['backslash-relative', ''],
      ['tab-relative', ''],
      ['javascript', ''],
    ]);
    expect(result.items[0].thumbUrl).toBe('');
    expect(result.items[1].thumbUrl).toBe('/media/public/a.webp');
  });

  it('maps raw author_id to authorId when present and leaves it undefined when absent', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'art-auth-1',
                author_id: 'user-owner-uuid',
                title: '共创作品 A',
                description: '含 author_id',
                category: '视觉',
                year: 2026,
                visibility: 'public',
                tags: ['共创'],
                cover_url: '/media/public/a.webp',
                sort_order: 15,
              },
              {
                id: 'art-auth-2',
                title: '无作者字段作品',
                description: '不含 author_id',
                category: '视觉',
                year: 2025,
                visibility: 'private',
                tags: [],
                cover_url: '/api/v1/media/m2',
                sort_order: 0,
              },
            ],
            counts: { public: 1, private: 1, total: 2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'pub-no-author',
                title: '公开作品',
                description: '',
                category: '装置',
                year: 2026,
                visibility: 'public',
                tags: [],
                cover_url: '/media/public/pub.webp',
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const spaceRes = await fetchSpaceArtworks();
    expect(spaceRes.items[0].authorId).toBe('user-owner-uuid');
    expect(spaceRes.items[0].sortOrder).toBe(15);
    expect(spaceRes.items[1].authorId).toBeUndefined();

    const pubRes = await fetchPublicArtworks();
    expect(pubRes.items[0].authorId).toBeUndefined();
  });

  it('sends numeric year and sort_order on updateArtwork and returns pagination metadata from fetchAuditLogs', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            item: {
              id: 'art-1',
              author_id: 'u-owner',
              title: '调序作品',
              description: '',
              category: '视觉',
              year: 2024,
              visibility: 'public',
              tags: [],
              cover_url: '/media/public/art-1.webp',
              sort_order: 42,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [],
            total: 75,
            limit: 50,
            offset: 50,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const updated = await updateArtwork('art-1', { year: 2024, sort_order: 42 });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/v1/artworks/art-1',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ year: 2024, sort_order: 42 }),
      }),
    );
    expect(updated.year).toBe(2024);
    expect(updated.sortOrder).toBe(42);
    expect(updated.authorId).toBe('u-owner');

    const auditPage = await fetchAuditLogs(50, 50);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/v1/audit-logs?limit=50&offset=50',
      expect.any(Object),
    );
    expect(auditPage).toEqual({ items: [], total: 75, limit: 50, offset: 50 });
  });
});
