import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

describe('SpaceApp (90-deg Overhead Curatorial Desk)', () => {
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

  it('completes 3-step matboard publish, opens prints stack library drawer for toggle/delete, and hides owner audit ledger from partner', async () => {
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

    const { container } = render(<SpaceApp />);

    await waitFor(() => {
      expect(container.querySelector('[data-space-desk="true"]')).not.toBeNull();
      expect(screen.getByText(/MAX 20 MB/i)).toBeTruthy();
    });

    // Partner must NEVER see owner-only LOG / 审计 notebook
    expect(container.querySelector('[data-owner-audit-ledger="true"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /LOG|审计/i })).toBeNull();

    // UploadDropzone archival crop-mark drag lock feedback (preserves state across child dragLeave)
    const dropzone = container.querySelector('[data-upload-dropzone="true"]') as HTMLDivElement | null;
    expect(dropzone).not.toBeNull();
    expect(dropzone?.getAttribute('data-dragging')).toBe('false');
    fireEvent.dragOver(dropzone!);
    expect(dropzone?.getAttribute('data-dragging')).toBe('true');
    const innerChild = dropzone!.querySelector('label');
    expect(innerChild).not.toBeNull();
    fireEvent(dropzone!, new MouseEvent('dragleave', { bubbles: true, relatedTarget: innerChild }));
    expect(dropzone?.getAttribute('data-dragging')).toBe('true');
    fireEvent.dragLeave(dropzone!);
    expect(dropzone?.getAttribute('data-dragging')).toBe('false');

    // Step 01: select image onto left white matboard
    const fileInput = screen.getByLabelText(/选择图片文件/i) as HTMLInputElement;
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'poster.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });

    // Step 02: slide-up sheet animates cleanly via harbor-sheet-enter
    const step02Sheet = container.querySelector('[data-step02-sheet="true"]');
    expect(step02Sheet).not.toBeNull();
    expect(step02Sheet?.className).toContain('harbor-sheet-enter');

    // Step 02: fill Chinese metadata slide-up overlay (opened on file selection or 02 button)
    fireEvent.change(screen.getByLabelText(/作品标题/i), { target: { value: '新公开海报' } });
    fireEvent.change(screen.getByLabelText(/作品分类/i), { target: { value: '品牌视觉' } });
    fireEvent.change(screen.getByLabelText(/创作说明/i), { target: { value: '三步发布测试' } });
    fireEvent.click(screen.getByRole('radio', { name: /公开到 art\./i }));

    // Step 03: publish via equal-width bottom slip bar
    fireEvent.click(screen.getByRole('button', { name: /03\s*发布至 ART\.|发布作品/i }));

    await waitFor(() => {
      expect(screen.getByText(/已发布并同步到公开作品集/i)).toBeTruthy();
    });

    // Open right prints library stack drawer to manage works
    const stackButton = container.querySelector('button[data-prints-stack="true"]') as HTMLButtonElement;
    expect(stackButton).not.toBeNull();
    fireEvent.click(stackButton);

    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('新公开海报')).toBeTruthy();
    expect(within(drawer).getByText('初版草图')).toBeTruthy();

    // Toggle visibility on art-1 & delete art-1 inside drawer
    fireEvent.click(within(drawer).getByRole('button', { name: /转为公开.*初版草图/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/artworks/art-1',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    fireEvent.click(within(drawer).getByRole('button', { name: /删除.*初版草图/i }));
    const confirmDialog = await screen.findByRole('dialog', { name: /确认删除/i });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /确认删除/i }));
    await waitFor(() => {
      expect(within(drawer).queryByText('初版草图')).toBeNull();
    });
  });

  it('renders owner-only LOG / 审计 ledger notebook and opens read-only Audit Log drawer', async () => {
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

    const { container } = render(<SpaceApp />);

    await waitFor(() => {
      expect(container.querySelector('button[data-owner-audit-ledger="true"]')).not.toBeNull();
    });

    fireEvent.click(container.querySelector('button[data-owner-audit-ledger="true"]')!);

    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
      expect(within(dialog).getByText('auth.login')).toBeTruthy();
    });
  });

  it('surfaces workspace 503 error and clears cache cleanly on 401 logout', async () => {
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
    await waitFor(() => {
      expect(queryClient.getQueryData(['space', 'artworks'])).toBeDefined();
    });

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

      const { container } = render(<SpaceApp />);
      await waitFor(() => {
        expect(container.querySelector('[data-space-desk="true"]')).not.toBeNull();
        expect(screen.getByText(/MAX 20 MB/i)).toBeTruthy();
      });

      const fileInput = screen.getByLabelText(/选择图片文件/i) as HTMLInputElement;
      const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'big.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [pngFile] } });
      const titleInput = screen.getByLabelText(/作品标题/i) as HTMLInputElement;
      fireEvent.change(titleInput, { target: { value: '待重试作品' } });
      fireEvent.click(screen.getByRole('button', { name: /03\s*发布至 ART\.|03\s*保存私密草稿|发布作品/i }));

      const publishAlert = await screen.findByRole('alert');
      expect(publishAlert.textContent).toMatch(/超出|体积/);
      expect(titleInput.value).toBe('待重试作品');

      // Open library drawer and test 503 delete error through confirmation dialog
      fireEvent.click(container.querySelector('button[data-prints-stack="true"]')!);
      const drawer = await screen.findByRole('dialog');
      fireEvent.click(within(drawer).getByRole('button', { name: /删除.*保留的作品/i }));
      const confirmDialog = await screen.findByRole('dialog', { name: /确认删除/i });
      fireEvent.click(within(confirmDialog).getByRole('button', { name: /确认删除/i }));
      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toMatch(/暂不可用|重试/);
      });
      expect(within(drawer).getByText('保留的作品')).toBeTruthy();

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toEqual([]);
    } finally {
      nodeProc?.off('unhandledRejection', onUnhandled);
      window.removeEventListener('unhandledrejection', onWindowUnhandled);
    }
  });

  it('closes owner audit drawer on 401 session expiry so subsequent partner login lands cleanly on desk', async () => {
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

    const { container } = render(<SpaceApp queryClient={queryClient} />);

    await waitFor(() => {
      expect(container.querySelector('button[data-owner-audit-ledger="true"]')).not.toBeNull();
    });
    fireEvent.click(container.querySelector('button[data-owner-audit-ledger="true"]')!);
    await screen.findByText(/安全审计日志/);

    // External 401 session expiry
    sessionRole = null;
    await queryClient.refetchQueries({ queryKey: ['auth', 'me'] });

    await waitFor(() => {
      expect(screen.getByLabelText(/用户名/i)).toBeTruthy();
    });

    // Partner logs in and sees clean desk with zero audit drawer or ledger
    fireEvent.change(screen.getByLabelText(/用户名/i), { target: { value: 'partner' } });
    fireEvent.change(screen.getByLabelText(/密码/i), { target: { value: 'good-pass' } });
    fireEvent.click(screen.getByRole('button', { name: /登录/i }));

    await waitFor(() => {
      expect(container.querySelector('[data-space-desk="true"]')).not.toBeNull();
      expect(screen.getByText(/MAX 20 MB/i)).toBeTruthy();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(container.querySelector('[data-owner-audit-ledger="true"]')).toBeNull();
  });

  it('requires 0px delete confirmation dialog where Cancel does not send DELETE and Confirm removes artwork', async () => {
    let deleteCalls = 0;
    let items = [
      {
        id: 'art-confirm-1',
        author_id: 'u0',
        title: '雾海雕塑 No.07',
        description: '测试删除二次确认',
        category: '装置',
        year: 2026,
        visibility: 'public',
        tags: ['雕塑'],
        cover_url: '/media/public/art-confirm-1.webp',
        sort_order: 5,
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
        return jsonResponse({
          items,
          counts: { public: items.length, private: 0, total: items.length },
        });
      }
      if (url.endsWith('/api/v1/artworks/art-confirm-1') && method === 'DELETE') {
        deleteCalls += 1;
        items = [];
        return jsonResponse({ deleted_id: 'art-confirm-1' });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(<SpaceApp />);
    await waitFor(() => {
      expect(container.querySelector('button[data-prints-stack="true"]')).not.toBeNull();
    });

    fireEvent.click(container.querySelector('button[data-prints-stack="true"]')!);
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('雾海雕塑 No.07')).toBeTruthy();

    // First click opens delete confirmation dialog with title, warning, and Cancel focused safely
    fireEvent.click(within(drawer).getByRole('button', { name: /删除.*雾海雕塑 No\.07/i }));
    const confirmDialog = await screen.findByRole('dialog', { name: /确认删除/i });
    expect(within(confirmDialog).getByText(/雾海雕塑 No\.07/)).toBeTruthy();
    expect(within(confirmDialog).getByText(/不可恢复/)).toBeTruthy();
    const cancelBtn = within(confirmDialog).getByRole('button', { name: /^取消$/ });
    expect(document.activeElement).toBe(cancelBtn);

    // Clicking Cancel closes confirm dialog and MUST NOT fire DELETE
    fireEvent.click(cancelBtn);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /确认删除/i })).toBeNull();
    });
    expect(deleteCalls).toBe(0);
    expect(within(drawer).getByText('雾海雕塑 No.07')).toBeTruthy();

    // Clicking Delete again and confirming triggers DELETE and removes item
    fireEvent.click(within(drawer).getByRole('button', { name: /删除.*雾海雕塑 No\.07/i }));
    const confirmDialogAgain = await screen.findByRole('dialog', { name: /确认删除/i });
    fireEvent.click(within(confirmDialogAgain).getByRole('button', { name: /确认删除/i }));

    await waitFor(() => {
      expect(deleteCalls).toBe(1);
      expect(within(drawer).queryByText('雾海雕塑 No.07')).toBeNull();
    });
  });

  it('edits numeric year and sort_order via PATCH and publishes optional sort_order from Step 02', async () => {
    const captured: {
      patchBody: Record<string, unknown> | null;
      sortOrderFormValue: FormDataEntryValue | null;
    } = {
      patchBody: null,
      sortOrderFormValue: null,
    };
    let items = [
      {
        id: 'art-edit-1',
        author_id: 'u0',
        title: '混凝土展墙研究',
        description: '由 owner 上传，partner 共创编辑',
        category: '空间',
        year: 2025,
        visibility: 'public',
        tags: ['展墙'],
        cover_url: '/media/public/edit-1.webp',
        sort_order: 10,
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
        return jsonResponse({
          items,
          counts: { public: items.length, private: 0, total: items.length },
        });
      }
      if (url.endsWith('/api/v1/artworks/art-edit-1') && method === 'PATCH') {
        captured.patchBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        items = items.map((item) =>
          item.id === 'art-edit-1'
            ? {
                ...item,
                year: Number(captured.patchBody?.year ?? item.year),
                sort_order: Number(captured.patchBody?.sort_order ?? item.sort_order),
              }
            : item,
        );
        return jsonResponse({ item: items[0] });
      }
      if (url.endsWith('/api/v1/artworks') && method === 'POST') {
        const fd = init?.body as FormData;
        captured.sortOrderFormValue = fd.get('sort_order');
        const created = {
          id: 'art-pub-sort',
          author_id: 'u1',
          title: String(fd.get('title') ?? ''),
          description: '',
          category: '视觉探索',
          year: 2026,
          visibility: 'public',
          tags: [],
          cover_url: '/media/public/pub-sort.webp',
          sort_order: Number(captured.sortOrderFormValue ?? 0),
        };
        items = [created, ...items];
        return jsonResponse({ item: created }, 201);
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(<SpaceApp />);
    await waitFor(() => {
      expect(container.querySelector('[data-space-desk="true"]')).not.toBeNull();
      expect(screen.getByText(/MAX 20 MB/i)).toBeTruthy();
    });

    // Step 01 + Step 02 optional sort_order publish
    const fileInput = screen.getByLabelText(/选择图片文件/i) as HTMLInputElement;
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'wall.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });
    fireEvent.change(screen.getByLabelText(/作品标题/i), { target: { value: '首屏权重新作' } });
    fireEvent.change(screen.getByLabelText(/展墙排序/i), { target: { value: '88' } });
    fireEvent.click(screen.getByRole('button', { name: /03\s*发布至 ART\./i }));

    await waitFor(() => {
      expect(captured.sortOrderFormValue).toBe('88');
    });

    // Open library drawer and edit owner's artwork as partner (ADR-0003 co-creation)
    fireEvent.click(container.querySelector('button[data-prints-stack="true"]')!);
    const drawer = await screen.findByRole('dialog');
    fireEvent.click(within(drawer).getByRole('button', { name: /编辑 混凝土展墙研究/i }));

    const yearInput = within(drawer).getByLabelText(/编辑年份 混凝土展墙研究/i) as HTMLInputElement;
    const sortInput = within(drawer).getByLabelText(/编辑排序权重 混凝土展墙研究/i) as HTMLInputElement;
    expect(yearInput.value).toBe('2025');
    expect(sortInput.value).toBe('10');

    fireEvent.change(yearInput, { target: { value: '2024' } });
    fireEvent.change(sortInput, { target: { value: '99' } });
    fireEvent.click(within(drawer).getByRole('button', { name: /保存修改/i }));

    await waitFor(() => {
      expect(captured.patchBody).not.toBeNull();
    });
    expect(captured.patchBody).toMatchObject({
      year: 2024,
      sort_order: 99,
    });
    expect(typeof captured.patchBody?.year).toBe('number');
    expect(typeof captured.patchBody?.sort_order).toBe('number');
  });

  it('paginates owner audit logs when total > 50 and expands/collapses row detail JSON with truncated ip_hash', async () => {
    const requestedAuditUrls: string[] = [];
    const page1Log = {
      id: 101,
      actor_username: 'partner',
      action: 'artwork.update',
      target_type: 'artwork',
      target_id: 'art-1',
      ip_hash: 'abcdef0123456789fedcba9876543210',
      result: 'ok',
      detail: { author_id: 'owner-uuid-1', visibility_changed: true },
      created_at: '2026-12-06T10:00:00Z',
    };
    const page2Log = {
      id: 51,
      actor_username: 'haoyu',
      action: 'artwork.delete',
      target_type: 'artwork',
      target_id: 'art-0',
      ip_hash: '11223344556677889900aabbccddeeff',
      result: 'ok',
      detail: { author_id: 'partner-uuid-2', reason: 'cleanup' },
      created_at: '2026-12-05T09:00:00Z',
    };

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
        requestedAuditUrls.push(url);
        if (url.includes('offset=50')) {
          return jsonResponse({
            items: [page2Log],
            total: 62,
            limit: 50,
            offset: 50,
          });
        }
        return jsonResponse({
          items: [page1Log],
          total: 62,
          limit: 50,
          offset: 0,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(<SpaceApp />);
    await waitFor(() => {
      expect(container.querySelector('button[data-owner-audit-ledger="true"]')).not.toBeNull();
    });

    fireEvent.click(container.querySelector('button[data-owner-audit-ledger="true"]')!);
    const dialog = await screen.findByRole('dialog');

    await waitFor(() => {
      expect(within(dialog).getByText('artwork.update')).toBeTruthy();
    });

    // Truncated ip_hash shown cleanly in row (full 32-char hash not jammed raw into table cell before expand)
    expect(within(dialog).getByText('abcdef01…3210')).toBeTruthy();
    expect(within(dialog).queryByText(/owner-uuid-1/)).toBeNull();

    // Click row to expand detail JSON
    fireEvent.click(within(dialog).getByText('artwork.update'));
    await waitFor(() => {
      expect(within(dialog).getByText(/owner-uuid-1/)).toBeTruthy();
      expect(within(dialog).getByText(/"visibility_changed": true/)).toBeTruthy();
    });

    // Click row again to collapse
    fireEvent.click(within(dialog).getByText('artwork.update'));
    expect(within(dialog).queryByText(/"visibility_changed": true/)).toBeNull();

    // Pagination: Prev disabled on page 1, Next enabled because total=62 > 50
    const prevBtn = within(dialog).getByRole('button', { name: /上一页/i }) as HTMLButtonElement;
    const nextBtn = within(dialog).getByRole('button', { name: /下一页/i }) as HTMLButtonElement;
    expect(prevBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(false);

    fireEvent.click(nextBtn);
    await waitFor(() => {
      expect(within(dialog).getByText('artwork.delete')).toBeTruthy();
    });
    expect(requestedAuditUrls).toContain('/api/v1/audit-logs?limit=50&offset=50');
    expect((within(dialog).getByRole('button', { name: /下一页/i }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(dialog).getByRole('button', { name: /上一页/i }) as HTMLButtonElement).disabled).toBe(false);

    // Click row on page 2 to inspect detail
    fireEvent.click(within(dialog).getByText('artwork.delete'));
    await waitFor(() => {
      expect(within(dialog).getByText(/partner-uuid-2/)).toBeTruthy();
    });
  });
});
