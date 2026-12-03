import { useMemo, useState } from 'react';
import type { ArtworkItem } from '@/shared/types/content';

export const ALL_CATEGORY = '全部';

export function filterPublicArtworks(items: readonly ArtworkItem[]): ArtworkItem[] {
  return items.filter((item) => item.visibility === 'public');
}

interface ArtworkGalleryProps {
  artworks: readonly ArtworkItem[];
  onSelectArtwork: (artwork: ArtworkItem) => void;
}

export function ArtworkGallery({ artworks, onSelectArtwork }: ArtworkGalleryProps) {
  const [activeCategory, setActiveCategory] = useState<string>(ALL_CATEGORY);

  const categories = useMemo(
    () => [ALL_CATEGORY, ...Array.from(new Set(artworks.map((item) => item.category)))],
    [artworks],
  );
  const safeCategory = categories.includes(activeCategory) ? activeCategory : ALL_CATEGORY;

  const visibleArtworks =
    safeCategory === ALL_CATEGORY
      ? artworks
      : artworks.filter((item) => item.category === safeCategory);

  return (
    <div className="space-y-8">
      <section aria-label="作品分类筛选" className="flex flex-wrap items-center gap-2.5">
        {categories.map((category) => {
          const isActive = safeCategory === category;
          return (
            <button
              key={category}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveCategory(category)}
              className={
                isActive
                  ? 'rounded-pill border border-cobalt-run bg-drip-ghost px-4 py-1.5 font-mono text-xs font-semibold tracking-[0.04em] text-glassy-sapphire transition-colors duration-150'
                  : 'rounded-pill border border-ash bg-ceramic-paper px-4 py-1.5 font-mono text-xs font-medium tracking-[0.04em] text-kiln-slate transition-colors duration-150 hover:border-cobalt-run hover:text-glassy-sapphire'
              }
            >
              {category}
            </button>
          );
        })}
      </section>

      <section className="grid gap-7 sm:grid-cols-2 lg:grid-cols-3">
        {visibleArtworks.map((artwork) => (
          <button
            key={artwork.id}
            type="button"
            onClick={() => onSelectArtwork(artwork)}
            className="group flex flex-col overflow-hidden rounded-md border border-ash bg-ceramic-paper text-left transition-[border-color,transform] duration-150 ease-[var(--ease-kiln)] hover:-translate-y-[1px] hover:border-cobalt-run"
          >
            {/* Neutral Ceramic Paper matboard preserves true artwork colors */}
            <div className="bg-ceramic-paper p-3 pb-0">
              <div className="aspect-[4/3] overflow-hidden rounded-sm border border-ash bg-ceramic-paper">
                <img
                  src={artwork.thumbUrl ?? artwork.coverUrl}
                  alt={artwork.title}
                  className="h-full w-full object-cover transition-transform duration-300 ease-[var(--ease-kiln)] group-hover:scale-[1.015]"
                />
              </div>
            </div>
            <div className="space-y-1.5 p-5">
              <h2 className="text-base font-semibold leading-snug text-glassy-sapphire">
                {artwork.title}
              </h2>
              <p className="font-mono text-xs font-medium tracking-[0.06em] text-kiln-slate">
                {artwork.category} · {artwork.year}
              </p>
              <p className="line-clamp-2 pt-0.5 text-sm leading-relaxed text-kiln-slate">
                {artwork.description}
              </p>
            </div>
          </button>
        ))}
      </section>
    </div>
  );
}
