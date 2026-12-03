import { useMemo, useState } from 'react';
import type { ArtworkItem } from '@/shared/types/content';

export const ALL_CATEGORY = '全部';

export function filterPublicArtworks(items: readonly ArtworkItem[]): ArtworkItem[] {
  return items.filter((item) => item.visibility === 'public');
}

interface ArtworkGalleryProps {
  artworks: readonly ArtworkItem[];
  onSelectArtwork: (artwork: ArtworkItem) => void;
  selectedCategory?: string;
  onCategoryChange?: (category: string) => void;
}

export function ArtworkGallery({
  artworks,
  onSelectArtwork,
  selectedCategory,
  onCategoryChange,
}: ArtworkGalleryProps) {
  const [internalCategory, setInternalCategory] = useState<string>(ALL_CATEGORY);

  const categories = useMemo(
    () => [ALL_CATEGORY, ...Array.from(new Set(artworks.map((item) => item.category)))],
    [artworks],
  );

  const currentCategory = selectedCategory ?? internalCategory;
  const safeCategory = categories.includes(currentCategory) ? currentCategory : ALL_CATEGORY;

  const setCategory = (category: string) => {
    if (onCategoryChange) {
      onCategoryChange(category);
    } else {
      setInternalCategory(category);
    }
  };

  const visibleArtworks =
    safeCategory === ALL_CATEGORY
      ? artworks
      : artworks.filter((item) => item.category === safeCategory);

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-pure-mat/15 pb-5">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-bold tracking-[0.04em] text-pure-mat uppercase">
            EXHIBITION ARCHIVE · 全部展陈
          </h2>
          <p className="font-mono text-xs tracking-[0.06em] text-neutral-400">
            LIVE WEBP ARCHIVE · {visibleArtworks.length} / {artworks.length} WORKS · ZERO COLOR CAST
          </p>
        </div>

        <section aria-label="作品分类筛选" className="flex flex-wrap items-center gap-2">
          {categories.map((category) => {
            const isActive = safeCategory === category;
            return (
              <button
                key={category}
                type="button"
                aria-pressed={isActive}
                onClick={() => setCategory(category)}
                className={
                  isActive
                    ? 'rounded-none border border-pure-mat bg-pure-mat px-4 py-1.5 font-mono text-xs font-semibold tracking-[0.06em] text-ink-black transition-colors duration-150'
                    : 'rounded-none border border-pure-mat/25 bg-ink-black px-4 py-1.5 font-mono text-xs font-medium tracking-[0.06em] text-neutral-300 transition-colors duration-150 hover:border-pure-mat hover:text-pure-mat'
                }
              >
                {category}
              </button>
            );
          })}
        </section>
      </div>

      <section className="grid gap-10 sm:grid-cols-2 lg:grid-cols-3">
        {visibleArtworks.map((artwork, idx) => (
          <button
            key={artwork.id}
            type="button"
            onClick={() => onSelectArtwork(artwork)}
            className="group flex flex-col rounded-none border border-pure-mat/15 bg-concrete-base text-left transition-colors duration-150 hover:border-pure-mat/65"
          >
            {/* Archival pure #FFFFFF matboard — 100% neutral zero color distortion */}
            <div className="bg-pure-mat p-4 sm:p-5">
              <div className="aspect-[4/3] overflow-hidden bg-neutral-100">
                <img
                  src={artwork.thumbUrl ?? artwork.coverUrl}
                  alt={artwork.title}
                  className="h-full w-full object-cover transition-transform duration-300 ease-[var(--ease-kiln)] group-hover:scale-[1.02]"
                />
              </div>
            </div>

            <div className="flex flex-1 flex-col justify-between space-y-2.5 p-5">
              <div className="space-y-1.5">
                <p className="font-mono text-[11px] tracking-[0.08em] text-neutral-400">
                  {String(idx + 1).padStart(2, '0')} / {artwork.category} — {artwork.year}
                </p>
                <h3 className="text-base font-semibold leading-snug text-pure-mat">
                  {artwork.title}
                </h3>
                {artwork.description && (
                  <p className="line-clamp-2 text-sm leading-relaxed text-neutral-300">
                    {artwork.description}
                  </p>
                )}
              </div>
              <span className="inline-block pt-1 font-mono text-[11px] tracking-[0.08em] text-neutral-400 transition-colors duration-150 group-hover:text-pure-mat">
                INSPECT 0° LIGHTBOX ↗
              </span>
            </div>
          </button>
        ))}
      </section>
    </div>
  );
}
