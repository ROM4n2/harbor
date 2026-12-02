import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { artworks, filterPublicArtworks } from '../data/artworks';
import { profile } from '../data/profile';
import { projects } from '../data/projects';
import { ArtApp } from '../pages/ArtApp';
import { PortfolioApp } from '../pages/PortfolioApp';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PortfolioApp (Main Job-Search Facade)', () => {
  it('renders profile positioning and project cards, and opens architecture modal in 1 click without private/game UI', () => {
    render(<PortfolioApp />);

    expect(screen.getByText(profile.name)).toBeTruthy();
    expect(screen.getByText(profile.headline)).toBeTruthy();

    const firstProject = projects[0];
    expect(screen.getByText(firstProject.title)).toBeTruthy();

    expect(screen.queryByText(/私密草稿/)).toBeNull();
    expect(screen.queryByText(/旅行青蛙/)).toBeNull();

    const detailButton = screen.getByRole('button', {
      name: new RegExp(`查看架构细节.*${firstProject.title}|${firstProject.title}`, 'i'),
    });
    fireEvent.click(detailButton);

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText(firstProject.architecture)).toBeTruthy();

    const closeButton = screen.getByRole('button', { name: /关闭|Close/i });
    fireEvent.click(closeButton);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('ArtApp (Public Partner Design Portfolio)', () => {
  it('renders public artworks only, filters by category, and opens artwork lightbox on static fallback', () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    render(<ArtApp />);

    const publicItems = filterPublicArtworks(artworks);
    expect(publicItems.length).toBeGreaterThan(0);
    expect(screen.getByText(publicItems[0].title)).toBeTruthy();

    const categories = Array.from(new Set(publicItems.map((item) => item.category)));
    expect(categories.length).toBeGreaterThan(1);

    const targetCategory = categories[1];
    fireEvent.click(screen.getByRole('button', { name: targetCategory }));

    const matching = publicItems.filter((item) => item.category === targetCategory);
    const nonMatching = publicItems.filter((item) => item.category !== targetCategory);
    expect(screen.getByText(matching[0].title)).toBeTruthy();
    if (nonMatching.length > 0) {
      expect(screen.queryByText(nonMatching[0].title)).toBeNull();
    }

    fireEvent.click(screen.getByRole('button', { name: new RegExp(matching[0].title, 'i') }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeTruthy();
    expect(within(dialog).getByText(matching[0].description)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /关闭|Close/i }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('loads dynamic public artworks from /api/v1/public/artworks when available', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'dyn-1',
                title: '动态上线的视觉作品',
                description: '来自 PostgreSQL 后端实时公开列表',
                category: '动态插画',
                year: 2026,
                visibility: 'public',
                tags: ['WebP'],
                cover_url: '/media/public/dyn-1.webp',
                thumb_url: '/media/public/dyn-1_thumb.webp',
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    render(<ArtApp />);

    await waitFor(() => {
      expect(screen.getByText('动态上线的视觉作品')).toBeTruthy();
    });
  });
});
