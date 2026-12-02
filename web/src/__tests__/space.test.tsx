import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpaceApp } from '@/apps/SpaceApp';
import { createHarborQueryClient } from '@/shared/query/queryClient';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const defaultLimits = {
  max_upload_bytes: 20 * 1024 * 1024,
  allowed_mime_types: ['image/png', 'image/jpeg', 'image/webp'],
  allowed_extensions: ['.png', '.jpg', '.jpeg', '.webp'],
  thumb_max_dimension: 640,
};

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('SpaceApp (Partner Co-Creation Studio)', () => {
  it('shows whitelist-only login with no signup link and displays 429 countdown', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ error: { code: 'unauthorized', message: 'auth required', error_class: 'permanent' } }, 401);
      }
      if (url.endsWith('/api/v1/auth/login')) {
        return jsonResponse(
          {
            error: {
              code: 'rate_limited',
              message: 'too many attempts',
              error_class: 'permanent',
              retry_after_seconds: 18,
            },
          },
          429,
          { 'Retry-After': '18' },
        );
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<SpaceApp />);

    await waitFor(() => {
      expect(screen.getByLabelText(/用户名/i)).toBeTruthy();
    });
    expect(screen.queryByText(/注册|创建账号|Sign up/i)).toBeNull();

    fireEvent.change(screen.getByLabelText(/用户名/i), { target: { value: 'partner' } });
    fireEvent.change(screen.getByLabelText(/密码/i), { target: { value: 'wrong-pass' } });
    fireEvent.click(screen.getByRole('button', { name: /登录/i }));

    await waitFor(() => {
      expect(screen.getByText(/18\s*秒/)).toBeTruthy();
    });
  });

  it('completes 3-step publish, visibility toggle, delete, and enforces partner vs owner audit tab', async () => {
    let items = [
      {
        id: 'art-1',
        title: '初版草图',
        description: '两人私密草稿',
        category: '交互界面',
        year: 2026,
        visibility: 'private',
        tags: ['草稿'],
        cover_url: '/api/v1/media/m1',
        thumb_url: '/api/v1/media/m1?variant=thumb',
        sort_order: 0,
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ user: { id: 'u1', username: 'partner', role: 'partner' } });
      }
      if (url.endsWith('/api/v1/meta/limits')) {
        return jsonResponse(defaultLimits);
      }
      if (url.includes('/api/v1/artworks') && method === 'GET') {
        const pub = items.filter((i) => i.visibility === 'public').length;
        return jsonResponse({ items, counts: { public: pub, private: items.length - pub, total: items.length } });
      }
      if (url.endsWith('/api/v1/artworks') && method === 'POST') {
        const created = {
          id: 'art-2',
          title: '新公开海报',
          description: '三步发布测试',
          category: '品牌视觉',
          year: 2026,
          visibility: 'public',
          tags: ['海报'],
          cover_url: '/media/public/art-2.webp',
          thumb_url: '/media/public/art-2_thumb.webp',
          sort_order: 0,
        };
        items = [created, ...items];
        return jsonResponse({ item: created }, 201);
      }
      if (url.endsWith('/api/v1/artworks/art-1') && method === 'PATCH') {
        items = items.map((i) => (i.id === 'art-1' ? { ...i, visibility: 'public' } : i));
        return jsonResponse({ item: items.find((i) => i.id === 'art-1') });
      }
      if (url.endsWith('/api/v1/artworks/art-1') && method === 'DELETE') {
        items = items.filter((i) => i.id !== 'art-1');
        return jsonResponse({ deleted_id: 'art-1' });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<SpaceApp />);

    await waitFor(() => {
      expect(screen.getByText('初版草图')).toBeTruthy();
    });

    // Partner must NOT see audit log tab
    expect(screen.queryByRole('tab', { name: /审计日志/ })).toBeNull();

    // 3-step upload & publish
    const fileInput = screen.getByLabelText(/选择图片文件/i) as HTMLInputElement;
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'poster.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });

    fireEvent.change(screen.getByLabelText(/作品标题/i), { target: { value: '新公开海报' } });
    fireEvent.change(screen.getByLabelText(/作品分类/i), { target: { value: '品牌视觉' } });
    fireEvent.change(screen.getByLabelText(/创作说明/i), { target: { value: '三步发布测试' } });
    fireEvent.click(screen.getByRole('radio', { name: /公开到 art\./i }));
    fireEvent.click(screen.getByRole('button', { name: /发布作品/i }));

    await waitFor(() => {
      expect(screen.getByText('新公开海报')).toBeTruthy();
    });

    // Toggle visibility on art-1 & delete art-1
    fireEvent.click(screen.getByRole('button', { name: /转为公开.*初版草图|切换可见性.*初版草图/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/artworks/art-1',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /删除.*初版草图/i }));
    await waitFor(() => {
      expect(screen.queryByText('初版草图')).toBeNull();
    });
  });

  it('shows audit log tab via Radix Tabs and loads audit entries for owner role', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ user: { id: 'u0', username: 'haoyu', role: 'owner' } });
      }
      if (url.endsWith('/api/v1/meta/limits')) {
        return jsonResponse(defaultLimits);
      }
      if (url.includes('/api/v1/artworks')) {
        return jsonResponse({ items: [], counts: { public: 0, private: 0, total: 0 } });
      }
      if (url.includes('/api/v1/audit-logs')) {
        return jsonResponse({
          items: [
            {
              id: 1,
              actor_username: 'haoyu',
              action: 'auth.login',
              target_type: 'user',
              target_id: 'u0',
              ip_hash: 'hash123',
              result: 'ok',
              detail: {},
              created_at: '2026-12-02T12:00:00Z',
            },
          ],
          total: 1,
          limit: 50,
          offset: 0,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<SpaceApp />);

    const auditTab = await screen.findByRole('tab', { name: /审计日志/i });
    fireEvent.mouseDown(auditTab, { button: 0 });
    fireEvent.click(auditTab);

    await waitFor(() => {
      expect(screen.getByText('auth.login')).toBeTruthy();
    });
  });

  it('surfaces workspace 503 error in studio view and clears cache cleanly on 401 logout or logout-all', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ user: { id: 'u1', username: 'partner', role: 'partner' } });
      }
      if (url.endsWith('/api/v1/meta/limits')) {
        return jsonResponse(defaultLimits);
      }
      if (url.includes('/api/v1/artworks')) {
        return jsonResponse(
          { error: { code: 'db_unavailable', message: 'db down', error_class: 'retryable' } },
          503,
        );
      }
      if (url.endsWith('/api/v1/auth/logout') && method === 'POST') {
        return jsonResponse({ error: { code: 'unauthorized', error_class: 'permanent' } }, 401);
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<SpaceApp />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/暂不可用|重试/);

    // Clicking logout when session was already revoked (401) returns cleanly to login view
    fireEvent.click(screen.getByRole('button', { name: /退出登录/i }));
    await waitFor(() => {
      expect(screen.getByLabelText(/用户名/i)).toBeTruthy();
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('clears cached artworks, limits, and audit queries on logout-all', async () => {
    const queryClient = createHarborQueryClient();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ user: { id: 'u0', username: 'haoyu', role: 'owner' } });
      }
      if (url.endsWith('/api/v1/meta/limits')) {
        return jsonResponse(defaultLimits);
      }
      if (url.includes('/api/v1/artworks')) {
        return jsonResponse({
          items: [
            {
              id: 'priv-1',
              title: '私密缓存校验项',
              description: '退出全端后应清除缓存',
              category: '草稿',
              year: 2026,
              visibility: 'private',
              tags: [],
              cover_url: '/api/v1/media/priv-1',
            },
          ],
          counts: { public: 0, private: 1, total: 1 },
        });
      }
      if (url.endsWith('/api/v1/auth/logout-all') && method === 'POST') {
        return jsonResponse({ ok: true });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<SpaceApp queryClient={queryClient} />);
    expect(await screen.findByText('私密缓存校验项')).toBeTruthy();
    expect(queryClient.getQueryData(['space', 'artworks'])).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /全端下线/i }));
    await waitFor(() => {
      expect(screen.getByLabelText(/用户名/i)).toBeTruthy();
    });

    expect(queryClient.getQueryData(['auth', 'me'])).toBeNull();
    expect(queryClient.getQueryData(['space', 'artworks'])).toBeUndefined();
    expect(queryClient.getQueryData(['meta', 'limits'])).toBeUndefined();
  });

  it('surfaces publish 413 and delete 503 errors cleanly while preserving form inputs and avoiding unhandled rejections', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    const onWindowUnhandled = (event: PromiseRejectionEvent) => {
      unhandled.push(event.reason);
    };
    const nodeProc = (
      globalThis as {
        process?: {
          on: (event: string, listener: (reason: unknown) => void) => void;
          off: (event: string, listener: (reason: unknown) => void) => void;
        };
      }
    ).process;
    nodeProc?.on('unhandledRejection', onUnhandled);
    window.addEventListener('unhandledrejection', onWindowUnhandled);

    try {
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.endsWith('/api/v1/auth/me')) {
          return jsonResponse({ user: { id: 'u1', username: 'partner', role: 'partner' } });
        }
        if (url.endsWith('/api/v1/meta/limits')) {
          return jsonResponse(defaultLimits);
        }
        if (url.includes('/api/v1/artworks') && method === 'GET') {
          return jsonResponse({
            items: [
              {
                id: 'art-1',
                title: '保留的作品',
                description: '测试删除失败',
                category: '插画',
                year: 2026,
                visibility: 'private',
                tags: [],
                cover_url: '/api/v1/media/m1',
              },
            ],
            counts: { public: 0, private: 1, total: 1 },
          });
        }
        if (url.endsWith('/api/v1/artworks') && method === 'POST') {
          return jsonResponse(
            { error: { code: 'payload_too_large', message: 'too large', error_class: 'permanent' } },
            413,
          );
        }
        if (url.endsWith('/api/v1/artworks/art-1') && method === 'DELETE') {
          return jsonResponse(
            { error: { code: 'db_unavailable', message: 'db down', error_class: 'retryable' } },
            503,
          );
        }
        return jsonResponse({}, 404);
      });
      vi.stubGlobal('fetch', fetchMock);

      render(<SpaceApp />);
      await screen.findByText('保留的作品');

      const fileInput = screen.getByLabelText(/选择图片文件/i) as HTMLInputElement;
      const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'big.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [pngFile] } });
      const titleInput = screen.getByLabelText(/作品标题/i) as HTMLInputElement;
      fireEvent.change(titleInput, { target: { value: '待重试作品' } });
      fireEvent.click(screen.getByRole('button', { name: /发布作品/i }));

      const publishAlert = await screen.findByRole('alert');
      expect(publishAlert.textContent).toMatch(/超出|体积/);
      expect(titleInput.value).toBe('待重试作品');

      fireEvent.click(screen.getByRole('button', { name: /删除.*保留的作品/i }));
      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toMatch(/暂不可用|重试/);
      });
      expect(screen.getByText('保留的作品')).toBeTruthy();

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toEqual([]);
    } finally {
      nodeProc?.off('unhandledRejection', onUnhandled);
      window.removeEventListener('unhandledrejection', onWindowUnhandled);
    }
  });

  it('resets activeTab to studio when owner session expires on audit tab and partner logs in', async () => {
    const queryClient = createHarborQueryClient();
    let sessionRole: 'owner' | 'partner' | null = 'owner';

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        if (!sessionRole) {
          return jsonResponse({ error: { code: 'unauthorized', error_class: 'permanent' } }, 401);
        }
        return jsonResponse({ user: { id: 'u0', username: sessionRole, role: sessionRole } });
      }
      if (url.endsWith('/api/v1/auth/login')) {
        sessionRole = 'partner';
        return jsonResponse({ user: { id: 'u1', username: 'partner', role: 'partner' } });
      }
      if (url.endsWith('/api/v1/meta/limits')) {
        return jsonResponse(defaultLimits);
      }
      if (url.includes('/api/v1/artworks')) {
        return jsonResponse({ items: [], counts: { public: 0, private: 0, total: 0 } });
      }
      if (url.includes('/api/v1/audit-logs')) {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<SpaceApp queryClient={queryClient} />);

    const auditTab = await screen.findByRole('tab', { name: /审计日志/i });
    fireEvent.mouseDown(auditTab, { button: 0 });
    fireEvent.click(auditTab);
    await screen.findByText(/安全审计日志/);

    // Simulate external session expiry via meQuery refetch returning 401 -> null
    sessionRole = null;
    await queryClient.refetchQueries({ queryKey: ['auth', 'me'] });

    await waitFor(() => {
      expect(screen.getByLabelText(/用户名/i)).toBeTruthy();
    });

    // Partner logs in and must immediately see studio content (never a blank audit tab)
    fireEvent.change(screen.getByLabelText(/用户名/i), { target: { value: 'partner' } });
    fireEvent.change(screen.getByLabelText(/密码/i), { target: { value: 'good-pass' } });
    fireEvent.click(screen.getByRole('button', { name: /登录/i }));

    await waitFor(() => {
      expect(screen.getByText('三步上传与分区发布')).toBeTruthy();
    });
  });
});
