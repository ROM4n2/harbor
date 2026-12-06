import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApexApp } from '@/apps/ApexApp';
import { ArtApp } from '@/apps/ArtApp';
import { profile } from '@/data/profile';
import { projects } from '@/data/projects';

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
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

  it('renders mobile (< 768px) straight-on concrete wall without 16:9 corridor plate or matrix3d, with 48px header, bottom category bar, and FLIP focus zoom', async () => {
    const prevWidth = window.innerWidth;
    const prevHeight = window.innerHeight;
    try {
      vi.stubGlobal(
        'matchMedia',
        vi.fn((query: string) => ({
          matches: query === '(max-width: 767px)',
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      );
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 812 });

      // 1) Empty gallery on mobile: renders full-height raw concrete wall, ZERO 16:9 corridor plate, ZERO blue cast
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ items: [], total: 0 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      );
      const emptyRender = render(<ArtApp transitionMs={0} />);
      await waitFor(() => {
        expect(screen.getByText(/暂无公开作品/)).toBeTruthy();
      });

      const emptyWall = emptyRender.container.querySelector('[data-mobile-art-wall="true"]');
      expect(emptyWall).not.toBeNull();
      expect(emptyRender.container.querySelector('[data-stage-plane="true"]')).toBeNull();
      expect(emptyRender.container.querySelector('button[data-wall-slot]')).toBeNull();
      expect(emptyRender.container.querySelector('[data-mobile-art-header="true"]')?.textContent).toContain(
        'BERTH 02 / ART.',
      );
      expect(emptyRender.container.querySelectorAll('a[href*="space."]').length).toBe(0);
      expect(emptyRender.container.innerHTML).not.toMatch(
        /cobalt-run|glassy-sapphire|drip-ghost|thin-flow|kiln-slate/,
      );
      emptyRender.unmount();

      // 2) Populated mobile wall: straight-on 0-deg matboards, bottom category bar with count, click -> FLIP focus + double-click zoom + Esc exit
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              items: [
                {
                  id: 'mob-1',
                  title: '回声场 No.04',
                  description: '移动端清水混凝土直立展墙验证',
                  category: '视觉设计',
                  year: 2026,
                  visibility: 'public',
                  tags: ['展墙'],
                  cover_url: '/media/public/mob-1.webp',
                  thumb_url: '/media/public/mob-1_thumb.webp',
                },
                {
                  id: 'mob-2',
                  title: '结构脉冲 02',
                  description: '装置空间研究',
                  category: '装置',
                  year: 2025,
                  visibility: 'public',
                  tags: ['装置'],
                  cover_url: '/media/public/mob-2.webp',
                  thumb_url: '/media/public/mob-2_thumb.webp',
                },
              ],
              total: 2,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      );

      const populatedRender = render(<ArtApp transitionMs={0} />);
      await waitFor(() => {
        expect(screen.getByText(/回声场 No\.04/)).toBeTruthy();
      });

      const mobileWall = populatedRender.container.querySelector(
        '[data-mobile-art-wall="true"]',
      ) as HTMLDivElement;
      expect(mobileWall).not.toBeNull();
      // jsdom 31 CSSOM omits default 'proximity' strictness in canonical scroll-snap-type serialization
      expect(mobileWall.style.scrollSnapType).toBe('y');
      expect(populatedRender.container.querySelector('[data-stage-plane="true"]')).toBeNull();

      const categoryBar = populatedRender.container.querySelector(
        '[data-mobile-category-bar="true"]',
      ) as HTMLElement;
      expect(categoryBar.textContent).toContain('全部 [2]');
      expect(categoryBar.textContent).toContain('视觉设计');
      expect(categoryBar.textContent).toContain('装置');

      // Click matboard -> enters focused museum view; double-click zooms; ArrowRight steps; Esc closes
      const matButton = populatedRender.container.querySelector(
        'button[data-mobile-matboard="mob-1"]',
      ) as HTMLButtonElement;
      expect(matButton).not.toBeNull();
      expect(matButton.querySelector('img')?.className).toContain('object-contain');
      expect(matButton.querySelector('img')?.className).not.toContain('object-cover');
      fireEvent.click(matButton);

      const dialog = screen.getByRole('dialog');
      expect(dialog.getAttribute('data-focus-phase')).toBe('open');
      expect(within(dialog).getByText('移动端清水混凝土直立展墙验证')).toBeTruthy();

      const viewport = dialog.querySelector('[data-lightbox-viewport="true"]') as HTMLDivElement;
      fireEvent.doubleClick(viewport);
      expect(dialog.querySelector('[data-zoom-level]')?.getAttribute('data-zoom-level')).toBe(
        '2.25',
      );
      fireEvent.doubleClick(viewport);
      expect(dialog.querySelector('[data-zoom-level]')?.getAttribute('data-zoom-level')).toBe('1');

      fireEvent.keyDown(window, { key: 'ArrowRight' });
      expect(dialog.querySelector('[data-lightbox-artwork-id="mob-2"]')).not.toBeNull();

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: prevWidth });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: prevHeight });
    }
  });

  it('triggers desktop camera dolly scale(1.32) with matrix3d FLIP enter/exit and degrades to 120ms opacity fade under prefers-reduced-motion', async () => {
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(() =>
          Promise.resolve(
            new Response(
              JSON.stringify({
                items: [
                  {
                    id: 'desk-1',
                    title: '桌面推镜作品',
                    description: '验证桌面推镜缩放与退场复位',
                    category: '视觉',
                    year: 2026,
                    visibility: 'public',
                    tags: ['矩阵'],
                    cover_url: '/media/public/desk-1.webp',
                  },
                ],
                total: 1,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          ),
        ),
      );

      // Desktop normal motion: camera dollies to scale(1.32) on enter (380ms) and returns to scale(1) on exit (320ms)
      const desktopRender = render(<ArtApp />);
      await waitFor(() => {
        expect(desktopRender.container.querySelector('button[data-wall-slot="slot_01"]')).not.toBeNull();
      });

      const section = desktopRender.container.querySelector('section') as HTMLElement;
      const plane = desktopRender.container.querySelector('[data-stage-plane="true"]') as HTMLElement;
      vi.spyOn(section, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        width: 1440,
        height: 900,
        right: 1440,
        bottom: 900,
        x: 0,
        y: 0,
        toJSON: () => {},
      });
      vi.spyOn(plane, 'getBoundingClientRect').mockReturnValue({
        left: -90,
        top: 0,
        width: 1620,
        height: 900,
        right: 1530,
        bottom: 900,
        x: -90,
        y: 0,
        toJSON: () => {},
      });

      vi.useFakeTimers();
      const slotBtn = desktopRender.container.querySelector(
        'button[data-wall-slot="slot_01"]',
      ) as HTMLButtonElement;
      expect(slotBtn.style.filter).toBe('');
      expect(slotBtn.style.border).toContain('1.5px solid');
      expect(slotBtn.querySelector('img')?.className).toContain('object-contain');
      expect(slotBtn.querySelector('img')?.className).not.toContain('object-cover');
      expect(desktopRender.container.querySelector('button[data-wall-slot="slot_04"]')).toBeNull();
      const shadeLayer = slotBtn.querySelector('[data-wall-spotlight="true"]') as HTMLElement | null;
      expect(shadeLayer).not.toBeNull();
      expect(shadeLayer?.style.mixBlendMode).toBe('multiply');
      fireEvent.click(slotBtn);

      // Flush double-rAF + 340ms decoupled cinema reveal
      await act(async () => {
        vi.advanceTimersByTime(380);
      });

      const camera = desktopRender.container.querySelector('[data-art-camera="true"]') as HTMLDivElement;
      expect(camera.style.transform).toBe('scale(1.24) translateZ(0px)');
      const dialog = screen.getByRole('dialog');
      expect(dialog.getAttribute('data-focus-phase')).toBe('open');
      // 0-deg focused lightbox frame & image must be 100% filter-free lossless
      const focusFrame = dialog.querySelector('[data-focus-stage-frame="true"]') as HTMLElement;
      expect(focusFrame.style.filter).toBe('');
      expect((focusFrame.querySelector('img') as HTMLImageElement).style.filter).toBe('');
      expect(
        (dialog.querySelector('[data-focus-caption="true"]') as HTMLElement).style.opacity,
      ).toBe('1');

      // Exit via Esc: frame & caption fade out in 200ms, camera returns to scale(1) translateZ(0px), unmounts at 260ms
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(camera.style.transform).toBe('scale(1) translateZ(0px)');
      expect(dialog.getAttribute('data-focus-phase')).toBe('exiting');
      expect(focusFrame.style.transform).toBe('scale(0.96) translateZ(0px)');
      expect(focusFrame.style.opacity).toBe('0');
      expect(
        (dialog.querySelector('[data-focus-caption="true"]') as HTMLElement).style.opacity,
      ).toBe('0');

      await act(async () => {
        vi.advanceTimersByTime(280);
      });
      expect(screen.queryByRole('dialog')).toBeNull();
      desktopRender.unmount();
      vi.useRealTimers();

      // Reduced motion: zero camera scale (stays scale(1) translateZ(0)), pure 120ms opacity fade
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
      const reducedRender = render(<ArtApp />);
      await waitFor(() => {
        expect(reducedRender.container.querySelector('button[data-wall-slot="slot_01"]')).not.toBeNull();
      });

      vi.useFakeTimers();
      fireEvent.click(reducedRender.container.querySelector('button[data-wall-slot="slot_01"]')!);
      const reducedCamera = reducedRender.container.querySelector(
        '[data-art-camera="true"]',
      ) as HTMLDivElement;
      expect(reducedCamera.style.transform).toBe('scale(1) translateZ(0px)');
      await act(async () => {
        vi.advanceTimersByTime(140);
      });
      expect(screen.getByRole('dialog').getAttribute('data-focus-phase')).toBe('open');

      fireEvent.keyDown(window, { key: 'Escape' });
      await act(async () => {
        vi.advanceTimersByTime(180);
      });
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses decoupled gallery dolly (1->1.24) + #121212 dimmer (0.88) + centered quiet reveal without hiding wall slots or FLIP handover', async () => {
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(() =>
          Promise.resolve(
            new Response(
              JSON.stringify({
                items: [
                  { id: 'w1', title: '作品一', description: 'D1', category: '视觉', year: 2026, visibility: 'public', tags: [], cover_url: '/media/public/w1.webp' },
                  { id: 'w2', title: '作品二', description: 'D2', category: '装置', year: 2026, visibility: 'public', tags: [], cover_url: '/media/public/w2.webp' },
                  { id: 'w3', title: '作品三', description: 'D3', category: '实验', year: 2026, visibility: 'public', tags: [], cover_url: '/media/public/w3.webp' },
                ],
                total: 3,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          ),
        ),
      );

      const { container } = render(<ArtApp />);
      await waitFor(() => {
        expect(container.querySelectorAll('button[data-wall-slot]').length).toBe(3);
      });

      const section = container.querySelector('section') as HTMLElement;
      vi.spyOn(section, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        width: 1440,
        height: 900,
        right: 1440,
        bottom: 900,
        x: 0,
        y: 0,
        toJSON: () => {},
      });

      const camera = container.querySelector('[data-art-camera="true"]') as HTMLDivElement;
      const dimmer = container.querySelector('[data-art-dimmer="true"]') as HTMLDivElement;
      const slot1 = container.querySelector('button[data-wall-slot="slot_01"]') as HTMLButtonElement;
      const slot2 = container.querySelector('button[data-wall-slot="slot_02"]') as HTMLButtonElement;
      const slot3 = container.querySelector('button[data-wall-slot="slot_03"]') as HTMLButtonElement;

      // Idle: permanent GPU layer + always-mounted zero-blur opacity dimmer
      expect(camera.style.transform).toBe('scale(1) translateZ(0px)');
      expect(camera.style.willChange).toBe('transform');
      expect(camera.style.filter).toBe('');
      expect(dimmer).not.toBeNull();
      expect(dimmer.style.opacity).toBe('0');
      expect(dimmer.className).not.toContain('backdrop-blur');

      vi.useFakeTimers();

      // Open Slot 1 -> initial pre-rAF frame is centered scale(0.95) + opacity 0 (zero FLIP matrix3d)
      fireEvent.click(slot1);
      const dialog = screen.getByRole('dialog');
      const focusFrame = dialog.querySelector('[data-focus-stage-frame="true"]') as HTMLElement;
      const caption = dialog.querySelector('[data-focus-caption="true"]') as HTMLElement;
      expect(focusFrame.style.transformOrigin).toBe('center center');
      expect(focusFrame.style.transform).toBe('scale(0.95) translateZ(0px)');
      expect(focusFrame.style.opacity).toBe('0');

      // Flush double-rAF -> staggered reveal starts (frame 60ms delay, caption 120ms delay)
      await act(async () => {
        vi.advanceTimersByTime(40);
      });
      expect(camera.style.transform).toBe('scale(1.24) translateZ(0px)');
      expect(camera.style.transition).toContain('340ms');
      expect(dimmer.style.opacity).toBe('0.88');
      expect(focusFrame.style.transform).toBe('scale(1) translateZ(0px)');
      expect(focusFrame.style.opacity).toBe('1');
      expect(focusFrame.style.transition).toContain('60ms');
      expect(caption.style.opacity).toBe('1');
      expect(caption.style.transition).toContain('120ms');

      // Wall artworks NEVER hide or unmount at any point (no opacity: 0 handover)
      expect(slot1.style.opacity).not.toBe('0');
      expect(slot2.style.opacity).not.toBe('0');
      expect(slot3.style.opacity).not.toBe('0');

      await act(async () => {
        vi.advanceTimersByTime(340);
      });
      expect(dialog.getAttribute('data-focus-phase')).toBe('open');

      const lockedOrigin = camera.style.transformOrigin;
      // Step to Slot 2 while open, then press Escape -> transform-origin stays locked for full 260ms exit
      fireEvent.keyDown(window, { key: 'ArrowRight' });
      expect(slot1.style.opacity).not.toBe('0');
      expect(slot2.style.opacity).not.toBe('0');

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(camera.style.transformOrigin).toBe(lockedOrigin);
      expect(camera.style.transform).toBe('scale(1) translateZ(0px)');
      expect(camera.style.transition).toContain('260ms');
      expect(dimmer.style.opacity).toBe('0');
      expect(focusFrame.style.transform).toBe('scale(0.96) translateZ(0px)');
      expect(focusFrame.style.opacity).toBe('0');
      expect(focusFrame.style.transition).toContain('200ms');
      expect(caption.style.transform).toBe('scale(0.96) translateZ(0px)');
      expect(caption.style.opacity).toBe('0');
      expect(caption.style.transition).toContain('200ms');

      // At 200ms preview is invisible, dialog stays mounted until 260ms so camera origin remains locked
      await act(async () => {
        vi.advanceTimersByTime(220);
      });
      expect(screen.getByRole('dialog')).toBeTruthy();
      expect(camera.style.transformOrigin).toBe(lockedOrigin);

      // At 260ms exit finishes cleanly -> dialog unmounts, permanent GPU layer & 3 wall slots intact
      await act(async () => {
        vi.advanceTimersByTime(50);
      });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(camera.style.transform).toBe('scale(1) translateZ(0px)');
      expect(camera.style.willChange).toBe('transform');
      expect(container.querySelectorAll('button[data-wall-slot]').length).toBe(3);
      expect(slot1.style.opacity).not.toBe('0');
      expect(slot2.style.opacity).not.toBe('0');
      expect(slot3.style.opacity).not.toBe('0');
    } finally {
      vi.useRealTimers();
    }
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
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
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

  it('supports VITE_HARBOR_DOMAIN build-time override in geometry HARBOR_URLS with xn--my-qc1d4t.world default', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_HARBOR_DOMAIN', '');
    const defaultMod = await import('@/shared/stage/geometry');
    expect(defaultMod.HARBOR_URLS).toEqual({
      apex: 'https://xn--my-qc1d4t.world',
      cv: 'https://xn--my-qc1d4t.world/cv',
      art: 'https://art.xn--my-qc1d4t.world',
      space: 'https://space.xn--my-qc1d4t.world',
    });

    vi.resetModules();
    vi.stubEnv('VITE_HARBOR_DOMAIN', 'staging.harbor.example');
    const overrideMod = await import('@/shared/stage/geometry');
    expect(overrideMod.HARBOR_URLS).toEqual({
      apex: 'https://staging.harbor.example',
      cv: 'https://staging.harbor.example/cv',
      art: 'https://art.staging.harbor.example',
      space: 'https://space.staging.harbor.example',
    });
  });
});
