import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HarborApiError,
  fetchMe,
  fetchMetaLimits,
  fetchPublicArtworks,
  login,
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
});
