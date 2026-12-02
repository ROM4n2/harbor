import { useEffect, useMemo, useState } from 'react';
import { Palette, Sparkles } from 'lucide-react';
import { fetchPublicArtworks } from '../api/harborApi';
import { ArtworkLightbox } from '../components/ArtworkLightbox';
import { artworks, filterPublicArtworks } from '../data/artworks';
import type { ArtworkItem } from '../types/content';

const ALL_CATEGORY = '全部';

export function ArtApp() {
  const fallbackArtworks = useMemo(() => filterPublicArtworks(artworks), []);
  const [publicArtworks, setPublicArtworks] = useState<ArtworkItem[]>(fallbackArtworks);
  const [activeCategory, setActiveCategory] = useState<string>(ALL_CATEGORY);
  const [selectedArtwork, setSelectedArtwork] = useState<ArtworkItem | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchPublicArtworks(controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.items.length > 0) {
          setPublicArtworks(filterPublicArtworks(res.items));
        }
      })
      .catch(() => {
        // Gracefully keep M1 static showcase baseline when API is unavailable.
      });
    return () => controller.abort();
  }, []);

  const categories = useMemo(
    () => [ALL_CATEGORY, ...Array.from(new Set(publicArtworks.map((item) => item.category)))],
    [publicArtworks],
  );

  const visibleArtworks =
    activeCategory === ALL_CATEGORY
      ? publicArtworks
      : publicArtworks.filter((item) => item.category === activeCategory);

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <header className="border-b border-stone-200 bg-stone-50/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5 text-amber-700" />
            <span className="font-semibold tracking-tight text-stone-900">
              Harbor Studio · 公开设计作品集
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3 py-1 text-xs text-stone-600">
            <Sparkles className="h-3.5 w-3.5 text-amber-600" />
            视觉设计 / 交互原型 / 概念插画
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-10 px-6 py-10">
        <section className="max-w-2xl space-y-3">
          <h1 className="text-3xl font-bold tracking-tight text-stone-900 sm:text-4xl">
            以克制版式与细腻光影，记录视觉与空间实验
          </h1>
          <p className="text-base leading-relaxed text-stone-600">
            独立公开作品展示区，聚焦品牌视觉系统、数字界面草图与插画氛围探索。点击任意作品可进入大图与创作说明视图。
          </p>
        </section>

        <section aria-label="作品分类筛选" className="flex flex-wrap gap-2">
          {categories.map((category) => {
            const isActive = activeCategory === category;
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
              onClick={() => setSelectedArtwork(artwork)}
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
      </main>

      <ArtworkLightbox artwork={selectedArtwork} onClose={() => setSelectedArtwork(null)} />
    </div>
  );
}
