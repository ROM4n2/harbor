import { useMemo, useState } from 'react';
import type { ArtworkFocusOrigin } from '@/features/artworks/focusOrigin';
import type { ArtworkItem } from '@/shared/types/content';

export const ALL_CATEGORY = '全部';

export function filterPublicArtworks(items: readonly ArtworkItem[]): ArtworkItem[] {
  return items.filter((item) => item.visibility === 'public');
}

interface ArtworkGalleryProps {
  artworks: readonly ArtworkItem[];
  onSelectArtwork: (artwork: ArtworkItem, origin?: ArtworkFocusOrigin) => void;
  selectedCategory?: string;
  onCategoryChange?: (category: string) => void;
  hiddenArtworkId?: string | null;
  registerCardRef?: (artworkId: string, el: HTMLElement | null) => void;
}

export function ArtworkGallery({
  artworks,
  onSelectArtwork,
  selectedCategory,
  onCategoryChange,
  hiddenArtworkId = null,
  registerCardRef,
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
            onClick={(event) => {
              const matEl =
                event.currentTarget.querySelector<HTMLElement>('[data-archive-matboard="true"]') ??
                event.currentTarget;
              const rect = matEl.getBoundingClientRect();
              const imgEl = matEl.querySelector('img');
              const naturalRatio =
                imgEl && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0
                  ? imgEl.naturalWidth / imgEl.naturalHeight
                  : undefined;
              onSelectArtwork(artwork, {
                rect: {
                  left: rect.left,
                  top: rect.top,
                  width: rect.width,
                  height: rect.height,
                },
                center: [rect.left + rect.width / 2, rect.top + rect.height / 2],
                aspectRatio: naturalRatio,
                source: 'archive-card',
              });
            }}
            className="group flex flex-col rounded-none border border-pure-mat/15 bg-concrete-base text-left transition-colors duration-150 hover:border-pure-mat/65"
          >
            {/* Archival pure #FFFFFF matboard — 100% neutral zero color distortion */}
            <div
              ref={(el) => registerCardRef?.(artwork.id, el)}
              data-archive-matboard="true"
              style={{ opacity: hiddenArtworkId === artwork.id ? 0 : 1 }}
              className="bg-pure-mat p-4 transition-opacity duration-150 sm:p-5"
            >
              <div className="flex aspect-[4/3] items-center justify-center overflow-hidden bg-pure-mat [container-type:size]">
                <div
                  data-mat-aperture="true"
                  className="relative inline-flex border border-black/12 transition-transform duration-300 ease-[var(--ease-kiln)] group-hover:scale-[1.02]"
                >
                  <img
                    src={artwork.thumbUrl ?? artwork.coverUrl}
                    alt={artwork.title}
                    className="block h-auto w-auto max-h-[calc(100cqh-2px)] max-w-[calc(100cqw-2px)] object-contain"
                  />
                  <span
                    aria-hidden="true"
                    style={{ boxShadow: 'inset 0 1px 2px rgba(0, 0, 0, 0.22)' }}
                    className="pointer-events-none absolute inset-0"
                  />
                </div>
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
