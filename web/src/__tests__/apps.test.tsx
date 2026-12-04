import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApexApp } from '@/apps/ApexApp';
import { ArtApp } from '@/apps/ArtApp';
import { profile } from '@/data/profile';
import { projects } from '@/data/projects';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ApexApp (Portal / and Career /cv)', () => {
  it('renders static architectural portal at / with 3-point linked berths, low-key SPACE., zero fetch calls, and transitions to /cv', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = render(<ApexApp initialEntries={['/']} transitionMs={0} />);

    expect(fetchSpy).not.toHaveBeenCalled();

    const cvDockLink = screen.getByRole('link', { name: /BERTH 01 — 工程与架构/i });
    expect(cvDockLink.getAttribute('href')).toBe('/cv');

    const artDockLink = screen.getByRole('link', { name: /BERTH 02 — 视觉作品集/i });
    expect(artDockLink.getAttribute('href')).toMatch(/^https:\/\/art\./);

    // Low-key SPACE. corner badge is allowed ONLY on Apex `/` (D2)
    const spaceLinks = container.querySelectorAll('a[href*="space."]');
    expect(spaceLinks.length).toBeGreaterThanOrEqual(1);

    // Zero AI mockup watermarks & architectural CV scanline beam present
    expect(screen.queryByText(/\bSOTM\b/i)).toBeNull();
    expect(screen.queryByText(/Awwwards/i)).toBeNull();
    expect(container.querySelector('[data-cv-scanline="true"]')).not.toBeNull();

    // 3-point linkage: focusing or hovering berth dock activates unified berth state
    const stageRoot = container.querySelector('[data-portal-root="true"]');
    expect(stageRoot).not.toBeNull();
    fireEvent.focus(cvDockLink);
    expect(stageRoot?.getAttribute('data-active-berth')).toBe('cv');
    fireEvent.blur(cvDockLink);
    expect(stageRoot?.getAttribute('data-active-berth')).toBe('');

    fireEvent.mouseEnter(artDockLink);
    expect(stageRoot?.getAttribute('data-active-berth')).toBe('art');
    fireEvent.mouseLeave(artDockLink);
    expect(stageRoot?.getAttribute('data-active-berth')).toBe('');

    fireEvent.click(cvDockLink);

    await waitFor(() => {
      expect(screen.getByText(profile.name)).toBeTruthy();
    });
    expect(screen.getByText(profile.headline)).toBeTruthy();
    expect(screen.getAllByText(projects[0].title).length).toBeGreaterThanOrEqual(1);
  });

  it('renders pure career command bridge at /cv with 3 console bays, live topology pulses, gliding callout, 0-deg drawer, PDF print, zero fetch and zero space. links', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const { container } = render(<ApexApp initialEntries={['/cv']} transitionMs={0} />);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByText(profile.name)).toBeTruthy();
    expect(screen.getAllByText(projects[0].title).length).toBeGreaterThanOrEqual(1);

    // 100% career-pure isolation
    const spaceLinks = container.querySelectorAll('a[href*="space."]');
    expect(spaceLinks.length).toBe(0);
    expect(screen.queryByText(/私密草稿/)).toBeNull();
    expect(screen.queryByText(/旅行青蛙/)).toBeNull();
    expect(screen.queryByText(/_private_media/)).toBeNull();

    // 3 console bays mapped to real projects[0..2] with live topology pulse tracks & gliding callout
    const bay1 = container.querySelector('button[data-console-bay="p01"]') as HTMLButtonElement | null;
    const bay2 = container.querySelector('button[data-console-bay="p02"]') as HTMLButtonElement | null;
    const bay3 = container.querySelector('button[data-console-bay="p03"]') as HTMLButtonElement | null;
    expect(bay1).not.toBeNull();
    expect(bay2).not.toBeNull();
    expect(bay3).not.toBeNull();
    expect(container.querySelectorAll('[data-topology-pulse="true"]').length).toBeGreaterThanOrEqual(3);
    expect(container.querySelector('[data-callout-glide="true"]')).not.toBeNull();

    // Hover/focus updates active console bay callout; click opens 0-deg drawer
    fireEvent.focus(bay2!);
    expect(container.querySelector('[data-active-bay="p02"]')).not.toBeNull();
    fireEvent.click(bay1!);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeTruthy();
    expect(within(dialog).getByText(projects[0].architecture)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: /关闭|Close/i }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // PDF export triggers window.print()
    const pdfButton = screen.getByRole('button', { name: /下载 PDF/i });
    fireEvent.click(pdfButton);
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back unknown apex routes to PortalPage', () => {
    render(<ApexApp initialEntries={['/non-existent-route']} />);
    expect(screen.getByRole('link', { name: /BERTH 01 — 工程与架构/i })).toBeTruthy();
  });
});

describe('ArtApp (Public Partner Design Portfolio — Zero Mock Fallback)', () => {
  it('shows retryable error banner on 503/network failure, never renders mock artworks, and recovers on retry', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'db_unavailable', message: 'database down', error_class: 'retryable' },
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'live-1',
                title: '真实后端恢复作品',
                description: '重试后成功从 Go API 加载',
                category: '品牌视觉',
                year: 2026,
                visibility: 'public',
                tags: ['WebP'],
                cover_url: '/media/public/live-1.webp',
                thumb_url: '/media/public/live-1_thumb.webp',
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<ArtApp />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/暂不可用|重试/);
    expect(screen.queryByText(/潮汐与灯塔品牌视觉系统/)).toBeNull();
    expect(screen.queryByText(/晴雨驿站/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /重试|重新加载/i }));

    await waitFor(() => {
      expect(screen.getByText('真实后端恢复作品')).toBeTruthy();
    });
  });

  it('shows retryable error banner on network error without mock fallback', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    render(<ArtApp />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/网络|重试/);
    expect(screen.queryByText(/潮汐与灯塔品牌视觉系统/)).toBeNull();
  });

  it('shows genuine empty state on 200 [] without rendering demo artworks', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ items: [], total: 0 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    render(<ArtApp />);

    await waitFor(() => {
      expect(screen.getByText(/暂无公开作品/)).toBeTruthy();
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/潮汐与灯塔品牌视觉系统/)).toBeNull();
  });

  it('filters live public artworks by category, hangs real works on concrete wall slots with zero blue tint or space. links, and navigates lossless #121212 lightbox', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'pub-1',
                title: '港湾字标系统',
                description: '品牌规范说明',
                category: '品牌视觉',
                year: 2026,
                visibility: 'public',
                tags: ['字标'],
                cover_url: '/media/public/pub-1.webp',
                thumb_url: '/media/public/pub-1_thumb.webp',
              },
              {
                id: 'pub-2',
                title: '空间排版草图',
                description: '交互网格说明',
                category: '交互界面',
                year: 2026,
                visibility: 'public',
                tags: ['网格'],
                cover_url: '/media/public/pub-2.webp',
                thumb_url: '/media/public/pub-2_thumb.webp',
              },
              {
                id: 'leak-guard',
                title: '不应出现的私密条目',
                description: 'private should be filtered',
                category: '私密',
                year: 2026,
                visibility: 'private',
                tags: [],
                cover_url: '/api/v1/media/leak',
              },
            ],
            total: 3,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const { container } = render(<ArtApp />);

    // Arrival gate curtain uses strict neutral #0E0E10 palette (zero blue cast)
    const arrivalCurtain = container.querySelector('[data-transition-curtain="true"]');
    expect(arrivalCurtain).not.toBeNull();
    expect(arrivalCurtain?.getAttribute('data-destination')).toBe('art');
    expect(container.innerHTML).not.toMatch(/cobalt-run|glassy-sapphire|drip-ghost|thin-flow|kiln-slate/);

    await waitFor(() => {
      expect(screen.getAllByText('港湾字标系统').length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByText('不应出现的私密条目')).toBeNull();

    // Strict isolation & 100% zero blue tint on art.
    expect(container.querySelectorAll('a[href*="space."]').length).toBe(0);
    expect(container.innerHTML).not.toMatch(/cobalt-run|glassy-sapphire|drip-ghost|thin-flow|kiln-slate/);

    // Only real artworks hang on wall slots (2 items => 2 wall slots, never padded with fake placeholders)
    const wallSlots = container.querySelectorAll('button[data-wall-slot]');
    expect(wallSlots.length).toBe(2);
    expect(container.querySelector('[data-art-callout="true"]')).not.toBeNull();
    const plaque = container.querySelector('[data-art-plaque="true"]');
    expect(plaque?.textContent).toContain('港湾字标系统');
    fireEvent.mouseEnter(wallSlots[1]!);
    expect(container.querySelector('[data-art-plaque="true"]')?.textContent).toContain('空间排版草图');

    // Filter exhibition stream by category
    const stream = container.querySelector('#exhibition-stream') as HTMLElement;
    expect(stream).not.toBeNull();
    fireEvent.click(within(stream).getByRole('button', { name: '交互界面' }));
    expect(within(stream).getByText('空间排版草图')).toBeTruthy();
    expect(within(stream).queryByText('港湾字标系统')).toBeNull();

    // Open #121212 lossless lightbox, verify keyed cross-fade frame, keyboard ArrowLeft navigation + zoom + close
    fireEvent.click(within(stream).getByRole('button', { name: /空间排版草图/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('交互网格说明')).toBeTruthy();
    const firstFrame = dialog.querySelector('[data-lightbox-artwork-id="pub-2"]');
    expect(firstFrame).not.toBeNull();
    expect(firstFrame?.className).toContain('harbor-lightbox-frame');

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(within(dialog).getByText('品牌规范说明')).toBeTruthy();
    expect(dialog.querySelector('[data-lightbox-artwork-id="pub-1"]')).not.toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: /放大/i }));
    expect(dialog.querySelector('[data-zoom-level]')?.getAttribute('data-zoom-level')).not.toBe('1');

    fireEvent.click(within(dialog).getByRole('button', { name: /关闭|Close/i }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('falls back to ALL_CATEGORY when the selected category disappears after refetch', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'pub-1',
                title: '港湾字标系统',
                description: '品牌规范说明',
                category: '品牌视觉',
                year: 2026,
                visibility: 'public',
                tags: ['字标'],
                cover_url: '/media/public/pub-1.webp',
              },
              {
                id: 'pub-2',
                title: '临时草图',
                description: '稍后下架的分类',
                category: '草图实验',
                year: 2026,
                visibility: 'public',
                tags: [],
                cover_url: '/media/public/pub-2.webp',
              },
            ],
            total: 2,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'pub-1',
                title: '港湾字标系统',
                description: '品牌规范说明',
                category: '品牌视觉',
                year: 2026,
                visibility: 'public',
                tags: ['字标'],
                cover_url: '/media/public/pub-1.webp',
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const { createHarborQueryClient } = await import('@/shared/query/queryClient');
    const queryClient = createHarborQueryClient();
    const { container } = render(<ArtApp queryClient={queryClient} />);

    await waitFor(() => {
      expect(screen.getAllByText('临时草图').length).toBeGreaterThanOrEqual(1);
    });

    const stream = container.querySelector('#exhibition-stream') as HTMLElement;
    fireEvent.click(within(stream).getByRole('button', { name: '草图实验' }));
    expect(within(stream).queryByText('港湾字标系统')).toBeNull();

    await queryClient.refetchQueries({ queryKey: ['public-artworks'] });

    await waitFor(() => {
      expect(within(stream).getByText('港湾字标系统')).toBeTruthy();
    });
  });

  it('uses non-passive wheel zoom in ArtworkLightbox and respects prefers-reduced-motion in ArtApp scrollToStream', async () => {
    const addListenerSpy = vi.spyOn(HTMLElement.prototype, 'addEventListener');
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'pub-wheel-1',
                title: '滚轮缩放检验',
                description: '检验非 passive wheel 监听与 reduced-motion 滚动',
                category: '视觉',
                year: 2026,
                visibility: 'public',
                tags: [],
                cover_url: '/media/public/pub-wheel-1.webp',
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const { container } = render(<ArtApp />);
    await waitFor(() => {
      expect(screen.getAllByText('滚轮缩放检验').length).toBeGreaterThanOrEqual(1);
    });

    const streamEl = container.querySelector('#exhibition-stream') as HTMLElement;
    const scrollSpy = vi.fn();
    streamEl.scrollIntoView = scrollSpy;

    fireEvent.click(screen.getByRole('button', { name: /漫游展览/i }));
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'auto' });

    fireEvent.click(container.querySelector('button[data-wall-slot="slot_01"]')!);
    const dialog = screen.getByRole('dialog');
    const viewport = dialog.querySelector('[data-lightbox-viewport="true"]') as HTMLDivElement;
    expect(viewport).not.toBeNull();

    const wheelRegistration = addListenerSpy.mock.calls.find(
      ([type, , options]) =>
        type === 'wheel' &&
        typeof options === 'object' &&
        options !== null &&
        (options as AddEventListenerOptions).passive === false,
    );
    expect(wheelRegistration).toBeDefined();

    const wheelEvent = new WheelEvent('wheel', { deltaY: -100, cancelable: true });
    act(() => {
      viewport.dispatchEvent(wheelEvent);
    });
    expect(wheelEvent.defaultPrevented).toBe(true);
    await waitFor(() => {
      expect(dialog.querySelector('[data-zoom-level]')?.getAttribute('data-zoom-level')).toBe(
        '1.25',
      );
    });
  });

  it('reactively pauses PortalPage WaterLevelRuler when prefers-reduced-motion changes to reduce', () => {
    const listeners = new Map<string, Set<(event: MediaQueryListEvent) => void>>();
    const state = { reduced: false };

    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        get matches() {
          if (query === '(pointer: fine)') return true;
          if (query === '(prefers-reduced-motion: reduce)') return state.reduced;
          return false;
        },
        media: query,
        onchange: null,
        addEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => {
          if (!listeners.has(query)) listeners.set(query, new Set());
          listeners.get(query)!.add(cb);
        },
        removeEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => {
          listeners.get(query)?.delete(cb);
        },
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );

    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
    const { container } = render(<ApexApp initialEntries={['/']} />);
    const cursor = container.querySelector('[data-water-ruler-cursor="true"]') as HTMLDivElement;
    expect(cursor).not.toBeNull();

    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientY: 200 }));
    });
    expect(cursor.style.top).toBe('20%');

    // Toggle prefers-reduced-motion dynamically without remounting
    act(() => {
      state.reduced = true;
      listeners.get('(prefers-reduced-motion: reduce)')?.forEach((cb) => {
        cb({ matches: true, media: '(prefers-reduced-motion: reduce)' } as MediaQueryListEvent);
      });
    });

    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientY: 800 }));
    });
    expect(cursor.style.top).toBe('20%');
  });
});
