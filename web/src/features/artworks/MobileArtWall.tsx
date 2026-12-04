import { RefreshCw } from 'lucide-react';
import { ALL_CATEGORY } from '@/features/artworks/ArtworkGallery';
import type { ArtworkFocusOrigin } from '@/features/artworks/focusOrigin';
import { TransitionLink } from '@/shared/stage/TransitionContext';
import { HARBOR_URLS } from '@/shared/stage/geometry';
import type { ArtworkItem } from '@/shared/types/content';

interface MobileArtWallProps {
  artworks: readonly ArtworkItem[];
  allCount: number;
  categories: readonly string[];
  selectedCategory: string;
  onCategoryChange: (category: string) => void;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  errorMessage: string;
  onRetry: () => void;
  focusActive: boolean;
  focusTransitionMs: number;
  hiddenArtworkId: string | null;
  registerFrameRef: (artworkId: string, el: HTMLButtonElement | null) => void;
  onSelectArtwork: (artwork: ArtworkItem, origin: ArtworkFocusOrigin) => void;
}

export function MobileArtWall({
  artworks,
  allCount,
  categories,
  selectedCategory,
  onCategoryChange,
  isPending,
  isError,
  isFetching,
  errorMessage,
  onRetry,
  focusActive,
  focusTransitionMs,
  hiddenArtworkId,
  registerFrameRef,
  onSelectArtwork,
}: MobileArtWallProps) {
  const chromeFadeStyle = {
    opacity: focusActive ? 0 : 1,
    transition: `opacity ${focusTransitionMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
  };

  const handleCardClick = (artwork: ArtworkItem, buttonEl: HTMLButtonElement) => {
    const rect = buttonEl.getBoundingClientRect();
    const imgEl = buttonEl.querySelector('img');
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
      source: 'mobile-wall',
    });
  };

  return (
    <div
      data-mobile-art-wall="true"
      className="relative h-dvh w-full overflow-x-hidden overflow-y-auto bg-[#363636] text-pure-mat [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      style={{ scrollSnapType: 'y proximity' }}
    >
      {/* Fixed neutral radial ceiling spotlight illuminating centered exhibition frame */}
      <div
        aria-hidden="true"
        data-focus-fade="true"
        style={chromeFadeStyle}
        className="art-concrete-spotlight pointer-events-none fixed inset-0 z-10"
      />

      {/* Minimalist 48px Transparent Top Header (Left: HARBOR / Right: BERTH 02 / ART.) */}
      <header
        data-mobile-art-header="true"
        data-focus-fade="true"
        style={chromeFadeStyle}
        className="fixed inset-x-0 top-0 z-30 flex h-12 items-center justify-between px-4"
      >
        <TransitionLink
          href={HARBOR_URLS.apex}
          targetSurface="home"
          aria-label="HARBOR 首页"
          className="font-display text-[22px] font-bold uppercase leading-none tracking-[-0.03em] text-pure-mat transition-opacity duration-150 hover:opacity-85"
        >
          HARBOR
        </TransitionLink>
        <span className="font-sans text-[15px] font-medium uppercase tracking-[0.06em] text-pure-mat/95">
          BERTH 02 / ART.
        </span>
      </header>

      {/* Center Scrollable Exhibition Stream on Straight-On Fair-Faced Concrete Wall */}
      <main id="exhibition-stream" className="art-concrete-wall relative min-h-dvh w-full">
        <div className="relative z-20 min-h-dvh w-full">
        {isPending && (
          <div className="flex min-h-dvh items-center justify-center px-6">
            <div className="rounded-none border border-pure-mat/30 bg-gallery-void/85 px-6 py-4 font-mono text-xs tracking-[0.08em] text-pure-mat backdrop-blur-[2px]">
              正在从服务端加载公开作品…
            </div>
          </div>
        )}

        {isError && (
          <div className="flex min-h-dvh items-center justify-center px-5">
            <div
              role="alert"
              className="flex w-full max-w-sm flex-col items-start gap-4 rounded-none border border-oxide-border bg-[#221015]/95 p-6 text-[#FFD8DF]"
            >
              <div className="space-y-1">
                <p className="text-sm font-semibold text-pure-mat">作品加载失败</p>
                <p className="text-sm">{errorMessage}</p>
              </div>
              <button
                type="button"
                disabled={isFetching}
                onClick={onRetry}
                className="inline-flex items-center gap-2 rounded-none border border-pure-mat bg-pure-mat px-4 py-2 font-mono text-xs font-semibold text-ink-black transition-colors duration-150 hover:bg-neutral-200 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>重新加载</span>
              </button>
            </div>
          </div>
        )}

        {!isPending && !isError && artworks.length === 0 && (
          <div className="flex min-h-dvh items-center justify-center px-6 pb-12">
            <div className="w-[86vw] max-w-[340px] rounded-none border border-pure-mat/25 bg-gallery-void/82 px-6 py-7 text-center backdrop-blur-[2px]">
              <p className="text-base font-medium text-pure-mat">暂无公开作品，敬请期待。</p>
              <p className="mt-2 font-mono text-xs tracking-[0.08em] text-neutral-300">
                LIVE GALLERY · 0 ITEMS PUBLISHED
              </p>
            </div>
          </div>
        )}

        {!isPending && !isError && artworks.length > 0 && (
          <div className="flex flex-col items-center gap-[15dvh] pt-[29dvh] pb-[28dvh]">
            {artworks.map((artwork, idx) => {
              const isHidden = hiddenArtworkId === artwork.id;
              return (
                <article
                  key={artwork.id}
                  data-mobile-artwork-item={artwork.id}
                  style={{ scrollSnapAlign: 'center' }}
                  className="flex w-full flex-col items-center"
                >
                  {/* 0-deg Straight-On Archival Pure #FFFFFF Matboard (86vw, 0px sharp corners) */}
                  <button
                    ref={(el) => registerFrameRef(artwork.id, el)}
                    type="button"
                    data-mobile-matboard={artwork.id}
                    aria-label={`聚焦赏析 ${artwork.title}（${artwork.year} · ${artwork.category}）`}
                    onClick={(event) => handleCardClick(artwork, event.currentTarget)}
                    style={{ opacity: isHidden ? 0 : 1 }}
                    className="group block w-[86vw] max-w-[360px] rounded-none border border-black/30 bg-pure-mat p-5 text-left transition-opacity duration-150 focus-visible:outline-2 focus-visible:outline-pure-mat"
                  >
                    <div className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-pure-mat [container-type:size]">
                      <div
                        data-mat-aperture="true"
                        className="relative inline-flex border border-black/12"
                      >
                        <img
                          src={artwork.coverUrl}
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
                  </button>

                  {/* Single-line minimalist wall label (Left: index + title / Right: year · category) */}
                  <div
                    data-focus-fade="true"
                    style={chromeFadeStyle}
                    className="mt-4 flex w-[86vw] max-w-[360px] items-baseline justify-between gap-3"
                  >
                    <h2 className="min-w-0 truncate text-[15px] font-medium tracking-[0.02em] text-pure-mat/95">
                      <span className="font-mono text-sm">
                        {String(idx + 1).padStart(2, '0')}
                      </span>{' '}
                      / {artwork.title}
                    </h2>
                    <span className="shrink-0 font-mono text-xs tracking-[0.04em] text-pure-mat/80">
                      {artwork.year} · {artwork.category}
                    </span>
                  </div>

                  {/* Subtle centered museum focus invitation */}
                  <p
                    data-focus-fade="true"
                    style={chromeFadeStyle}
                    className="mt-5 text-center font-sans text-xs tracking-[0.14em] text-pure-mat/58"
                  >
                    点击聚焦赏析
                  </p>
                </article>
              );
            })}
          </div>
        )}
        </div>
      </main>

      {/* Fixed Single-Line Dark Translucent Category Bar (safe-area aware) */}
      <nav
        aria-label="作品分类筛选"
        data-mobile-category-bar="true"
        data-focus-fade="true"
        style={{
          ...chromeFadeStyle,
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-pure-mat/15 bg-gallery-void/78 backdrop-blur-md"
      >
        <div className="flex h-12 items-center overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="mx-auto flex items-center gap-2.5 whitespace-nowrap">
            {categories.map((category, idx) => {
              const isActive = selectedCategory === category;
              const label = category === ALL_CATEGORY ? `${ALL_CATEGORY} [${allCount}]` : category;
              return (
                <span key={category} className="inline-flex shrink-0 items-center gap-2.5">
                  {idx > 0 && (
                    <span aria-hidden="true" className="text-pure-mat/40">
                      ·
                    </span>
                  )}
                  <button
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onCategoryChange(category)}
                    className={
                      isActive
                        ? 'rounded-none px-1 py-1 text-sm font-semibold tracking-[0.04em] text-pure-mat transition-opacity duration-150'
                        : 'rounded-none px-1 py-1 text-sm font-normal tracking-[0.04em] text-pure-mat/65 transition-opacity duration-150 hover:text-pure-mat'
                    }
                  >
                    {label}
                  </button>
                </span>
              );
            })}
          </div>
        </div>
      </nav>
    </div>
  );
}
