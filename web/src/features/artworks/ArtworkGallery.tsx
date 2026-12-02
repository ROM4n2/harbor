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
      <section aria-label="作品分类筛选" className="flex flex-wrap gap-2">
        {categories.map((category) => {
          const isActive = safeCategory === category;
          return (
            <button
              key={category}
              type="button"
              onClick={() => setActiveCategory(category)}
              className={
                isActive
                  ? 'rounded-full bg-stone-900 px-4 py-1.5 text-sm font-medium text-stone-50 transition'
                  : 'rounded-full border border-stone-300 bg-white px-4 py-1.5 text-sm text-stone-700 transition hover:border-stone-500'
              }
            >
              {category}
            </button>
          );
        })}
      </section>

      <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {visibleArtworks.map((artwork) => (
          <button
            key={artwork.id}
            type="button"
            onClick={() => onSelectArtwork(artwork)}
            className="group overflow-hidden rounded-2xl border border-stone-200 bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <div className="aspect-[4/3] overflow-hidden bg-stone-100">
              <img
                src={artwork.thumbUrl ?? artwork.coverUrl}
                alt={artwork.title}
                className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
              />
            </div>
            <div className="space-y-2 p-5">
              <p className="text-xs font-medium text-amber-700">
                {artwork.category} · {artwork.year}
              </p>
              <h2 className="text-base font-semibold text-stone-900">{artwork.title}</h2>
              <p className="line-clamp-2 text-sm text-stone-600">{artwork.description}</p>
            </div>
          </button>
        ))}
      </section>
    </div>
  );
}
