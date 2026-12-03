import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  it('renders static architectural portal at / with 3-point linked berths, low-key SPACE., zero fetch calls, and navigates to /cv', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = render(<ApexApp initialEntries={['/']} />);

    expect(fetchSpy).not.toHaveBeenCalled();

    const cvDockLink = screen.getByRole('link', { name: /BERTH 01 — 工程与架构/i });
    expect(cvDockLink.getAttribute('href')).toBe('/cv');

    const artDockLink = screen.getByRole('link', { name: /BERTH 02 — 视觉作品集/i });
    expect(artDockLink.getAttribute('href')).toMatch(/^https:\/\/art\./);

    // Low-key SPACE. corner badge is allowed ONLY on Apex `/` (D2)
    const spaceLinks = container.querySelectorAll('a[href*="space."]');
    expect(spaceLinks.length).toBeGreaterThanOrEqual(1);

    // Zero AI mockup watermarks
    expect(screen.queryByText(/\bSOTM\b/i)).toBeNull();
    expect(screen.queryByText(/Awwwards/i)).toBeNull();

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

    expect(screen.getByText(profile.name)).toBeTruthy();
    expect(screen.getByText(profile.headline)).toBeTruthy();
    expect(screen.getByText(projects[0].title)).toBeTruthy();
  });

  it('renders pure career command bridge at /cv with 3 console bays, 0-deg drawer, PDF print, zero fetch and zero space. links', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const { container } = render(<ApexApp initialEntries={['/cv']} />);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByText(profile.name)).toBeTruthy();
    expect(screen.getAllByText(projects[0].title).length).toBeGreaterThanOrEqual(1);

    // 100% career-pure isolation
    const spaceLinks = container.querySelectorAll('a[href*="space."]');
    expect(spaceLinks.length).toBe(0);
    expect(screen.queryByText(/私密草稿/)).toBeNull();
    expect(screen.queryByText(/旅行青蛙/)).toBeNull();
    expect(screen.queryByText(/_private_media/)).toBeNull();

    // 3 console bays mapped to real projects[0..2]
    const bay1 = container.querySelector('button[data-console-bay="p01"]') as HTMLButtonElement | null;
    const bay2 = container.querySelector('button[data-console-bay="p02"]') as HTMLButtonElement | null;
    const bay3 = container.querySelector('button[data-console-bay="p03"]') as HTMLButtonElement | null;
    expect(bay1).not.toBeNull();
    expect(bay2).not.toBeNull();
    expect(bay3).not.toBeNull();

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

  it('filters live public artworks by category and opens accessible ArtworkLightbox', async () => {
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

    render(<ArtApp />);

    await waitFor(() => {
      expect(screen.getByText('港湾字标系统')).toBeTruthy();
    });
    expect(screen.queryByText('不应出现的私密条目')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '交互界面' }));
    expect(screen.getByText('空间排版草图')).toBeTruthy();
    expect(screen.queryByText('港湾字标系统')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /空间排版草图/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('交互网格说明')).toBeTruthy();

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
    render(<ArtApp queryClient={queryClient} />);

    await waitFor(() => {
      expect(screen.getByText('临时草图')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '草图实验' }));
    expect(screen.queryByText('港湾字标系统')).toBeNull();

    await queryClient.refetchQueries({ queryKey: ['public-artworks'] });

    await waitFor(() => {
      expect(screen.getByText('港湾字标系统')).toBeTruthy();
    });
  });
});
