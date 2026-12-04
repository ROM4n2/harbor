import { useEffect, useMemo, useState } from 'react';
import { QueryClientProvider, useQuery, type QueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import {
  ALL_CATEGORY,
  ArtworkGallery,
  filterPublicArtworks,
} from '@/features/artworks/ArtworkGallery';
import { ArtworkLightbox } from '@/features/artworks/ArtworkLightbox';
import { HarborApiError, fetchPublicArtworks } from '@/shared/api/harborApi';
import { createHarborQueryClient } from '@/shared/query/queryClient';
import { HarborTopBar } from '@/shared/stage/HarborTopBar';
import { TransitionProvider, useHarborTransition } from '@/shared/stage/TransitionContext';
import {
  ViewportStage,
  usePrefersReducedMotion,
  type DebugQuad,
  type StageMetrics,
} from '@/shared/stage/ViewportStage';
import { geometryManifest } from '@/shared/stage/geometry';
import { computeHomographyMatrix3d, denormalizeCorners } from '@/shared/stage/homography';
import type { ArtworkItem } from '@/shared/types/content';

const WALL_SLOT_ORDER = [
  { key: 'slot_01_foreground_left', shortId: 'slot_01', padClass: 'p-6', src: { width: 320, height: 420 } },
  { key: 'slot_02_midground_plinth', shortId: 'slot_02', padClass: 'p-3.5', src: { width: 180, height: 260 } },
  { key: 'slot_03_deep_center', shortId: 'slot_03', padClass: 'p-3', src: { width: 160, height: 200 } },
  { key: 'slot_04_far_back', shortId: 'slot_04', padClass: 'p-2.5', src: { width: 140, height: 170 } },
] as const;

function useIsCompactViewport(): boolean {
  const [compact, setCompact] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(max-width: 767px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (event: MediaQueryListEvent) => setCompact(event.matches);
    setCompact(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return compact;
}

function ArtGalleryShell() {
  const isCompact = useIsCompactViewport();
  const reducedMotion = usePrefersReducedMotion();
  const { lensDiveStyle } = useHarborTransition();
  const [selectedArtwork, setSelectedArtwork] = useState<ArtworkItem | null>(null);
  const [activeSlotIdx, setActiveSlotIdx] = useState<number>(0);
  const [selectedCategory, setSelectedCategory] = useState<string>(ALL_CATEGORY);

  const { data, isPending, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['public-artworks'],
    queryFn: ({ signal }) => fetchPublicArtworks(signal),
  });

  const publicArtworks = useMemo(() => filterPublicArtworks(data?.items ?? []), [data?.items]);
  const featuredArtworks = publicArtworks.slice(0, WALL_SLOT_ORDER.length);
  const categories = useMemo(
    () => [ALL_CATEGORY, ...Array.from(new Set(publicArtworks.map((item) => item.category)))],
    [publicArtworks],
  );
  const safeCategory = categories.includes(selectedCategory) ? selectedCategory : ALL_CATEGORY;

  const errorMessage =
    error instanceof HarborApiError
      ? error.message
      : '作品集服务暂不可用，请稍后重试';

  const plate = geometryManifest.plates['art-desktop'];
  const debugQuads: DebugQuad[] = WALL_SLOT_ORDER.map((slot) => ({
    id: slot.shortId,
    corners: plate.wall_slots[slot.key].corners,
    label: slot.shortId.toUpperCase(),
  }));

  const safeActiveIdx =
    featuredArtworks.length > 0 ? Math.min(activeSlotIdx, featuredArtworks.length - 1) : -1;
  const activeArtwork = safeActiveIdx >= 0 ? featuredArtworks[safeActiveIdx] : null;
  const activeWallSlot = safeActiveIdx >= 0 ? WALL_SLOT_ORDER[safeActiveIdx] : null;

  const scrollToStream = (category?: string) => {
    if (category) {
      setSelectedCategory(category);
    }
    const el = document.getElementById('exhibition-stream');
    el?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const renderWallOverlay = (metrics: StageMetrics) => {
    if (featuredArtworks.length === 0) return null;

    // Active artwork museum plaque coordinates (positioned cleanly in neutral concrete floor space)
    const activeCorners = activeWallSlot ? plate.wall_slots[activeWallSlot.key].corners : null;
    const plaqueX = activeCorners
      ? Math.min(0.68, activeCorners[2][0] + 0.072) * metrics.renderedW
      : 0;
    const plaqueY = activeCorners
      ? Math.min(0.82, activeCorners[2][1] + 0.082) * metrics.renderedH
      : 0;

    return (
      <>
        {featuredArtworks.map((artwork, idx) => {
          const slotDef = WALL_SLOT_ORDER[idx];
          const spec = plate.wall_slots[slotDef.key];
          const matrix = computeHomographyMatrix3d(
            slotDef.src,
            denormalizeCorners(spec.corners, metrics.renderedW, metrics.renderedH),
          );
          if (!matrix) return null;

          return (
            <button
              key={artwork.id}
              type="button"
              data-wall-slot={slotDef.shortId}
              aria-label={`查看作品 ${artwork.title}（${artwork.category} · ${artwork.year}）`}
              onMouseEnter={() => setActiveSlotIdx(idx)}
              onFocus={() => setActiveSlotIdx(idx)}
              onClick={() => setSelectedArtwork(artwork)}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: `${slotDef.src.width}px`,
                height: `${slotDef.src.height}px`,
                transformOrigin: '0 0',
                transform: matrix,
                backgroundColor: spec.mat_color,
                animationDelay: `${idx * 75}ms`,
              }}
              className={`harbor-screen-enter group block overflow-hidden rounded-none ${slotDef.padClass} transition-opacity duration-200 focus-visible:outline-2 focus-visible:outline-pure-mat`}
            >
              <img
                src={artwork.coverUrl}
                alt={artwork.title}
                className="block h-full w-full object-cover"
              />
            </button>
          );
        })}

        {/* Crisp 0-degree museum title plaque smoothly gliding on GPU transform (desktop) */}
        {!isCompact && activeArtwork && activeCorners && (
          <button
            type="button"
            data-art-plaque="true"
            onClick={() => setSelectedArtwork(activeArtwork)}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              transform: `translate3d(${plaqueX}px, ${plaqueY}px, 0)`,
              transition: reducedMotion
                ? 'none'
                : 'transform 380ms var(--ease-cinema), border-color 150ms var(--ease-kiln), background-color 150ms var(--ease-kiln), color 150ms var(--ease-kiln)',
            }}
            className="z-20 rounded-none border border-pure-mat/45 bg-gallery-void/85 px-3 py-1.5 font-mono text-xs tracking-[0.04em] text-pure-mat hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black"
          >
            <span key={activeArtwork.id} className="harbor-fade-enter inline-block">
              {String(safeActiveIdx + 1).padStart(2, '0')} / {activeArtwork.title} — {activeArtwork.year}
            </span>
          </button>
        )}
      </>
    );
  };

  const renderWallSvgOverlay = (metrics: StageMetrics) => {
    if (isCompact || !activeWallSlot) return null;
    const corners = plate.wall_slots[activeWallSlot.key].corners;
    const framePoints = corners
      .map(([x, y]) => `${(x * metrics.plateWidth).toFixed(1)},${(y * metrics.plateHeight).toFixed(1)}`)
      .join(' ');
    const sx = corners[2][0] * metrics.plateWidth;
    const sy = (corners[1][1] + (corners[2][1] - corners[1][1]) * 0.78) * metrics.plateHeight;
    const ex = Math.min(0.68, corners[2][0] + 0.072) * metrics.plateWidth;
    const ey = Math.min(0.82, corners[2][1] + 0.082) * metrics.plateHeight;

    return (
      <g key={activeWallSlot.key} data-art-callout="true" className="harbor-fade-enter">
        <polygon
          points={framePoints}
          fill="none"
          stroke="rgba(255,255,255,0.72)"
          strokeWidth="1.2"
          vectorEffect="non-scaling-stroke"
        />
        <line
          x1={sx}
          y1={sy}
          x2={ex}
          y2={ey}
          stroke="rgba(255,255,255,0.8)"
          strokeWidth="1.2"
          vectorEffect="non-scaling-stroke"
        />
        <rect x={sx - 2} y={sy - 2} width="4" height="4" fill="#FFFFFF" />
      </g>
    );
  };

  return (
    <div
      data-art-root="true"
      className="neutral-surface min-h-screen bg-gallery-void text-pure-mat"
    >
      {/* First Viewport: BERTH 02 Raw Concrete Museum Stage */}
      <section aria-label="BERTH 02 清水混凝土美术馆展厅" className="relative overflow-hidden bg-concrete-base">
        {isCompact && (
          <HarborTopBar
            activeRoute="art"
            tone="neutral"
            showSpaceLink={false}
            useApexRouter={false}
            className="border-b border-pure-mat/15 bg-gallery-void"
          />
        )}

        <div data-lens-stage="true" style={lensDiveStyle}>
          <div className="harbor-lens-enter">
          <ViewportStage
          plateSrc={`/${plate.file}`}
          plateWidth={plate.width}
          plateHeight={plate.height}
          plateAlt="Harbor BERTH 02 清水混凝土美术馆长廊"
          backdropColor="#1A1A1A"
          mode={isCompact ? 'contain-width' : 'cover'}
          debugQuads={debugQuads}
          renderStageOverlay={renderWallOverlay}
          renderSvgOverlay={renderWallSvgOverlay}
        >
          {!isCompact && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
              <HarborTopBar
                activeRoute="art"
                tone="neutral"
                showSpaceLink={false}
                useApexRouter={false}
              />
            </div>
          )}

          {/* Honest zero-mock status notices directly on concrete stage when loading / error / empty */}
          {isPending && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-4">
              <div className="rounded-none border border-pure-mat/30 bg-gallery-void/90 px-6 py-4 font-mono text-xs tracking-[0.08em] text-pure-mat">
                正在从服务端加载公开作品…
              </div>
            </div>
          )}

          {isError && (
            <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center px-4">
              <div
                role="alert"
                className="flex max-w-xl flex-col items-start justify-between gap-4 rounded-none border border-oxide-border bg-[#221015]/95 p-6 text-[#FFD8DF] sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-pure-mat">作品加载失败</p>
                  <p className="text-sm">{errorMessage}</p>
                </div>
                <button
                  type="button"
                  disabled={isFetching}
                  onClick={() => void refetch()}
                  className="inline-flex shrink-0 items-center gap-2 rounded-none border border-pure-mat bg-pure-mat px-4 py-2 font-mono text-xs font-semibold text-ink-black transition-colors duration-150 hover:bg-neutral-200 disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>重新加载</span>
                </button>
              </div>
            </div>
          )}

          {!isPending && !isError && publicArtworks.length === 0 && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-4">
              <div className="rounded-none border border-pure-mat/25 bg-gallery-void/88 px-8 py-6 text-center">
                <p className="text-base font-medium text-pure-mat">暂无公开作品，敬请期待。</p>
                <p className="mt-2 font-mono text-xs tracking-[0.08em] text-neutral-400">
                  LIVE GALLERY · 0 ITEMS PUBLISHED
                </p>
              </div>
            </div>
          )}

          {/* Bottom Centered Neutral Museum Control Bar matching art-desktop-ref.jpg */}
          {!isCompact && !isPending && !isError && publicArtworks.length > 0 && (
            <nav
              aria-label="展厅导览控制条"
              className="harbor-dock-enter pointer-events-auto absolute inset-x-0 bottom-6 z-30 flex justify-center px-4"
            >
              <div className="flex flex-wrap items-center gap-3 rounded-none border border-pure-mat/20 bg-gallery-void/72 px-5 py-2.5 text-sm text-pure-mat backdrop-blur-[2px]">
                {categories.slice(0, 4).map((category, idx) => (
                  <span key={category} className="inline-flex items-center gap-3">
                    {idx > 0 && (
                      <span aria-hidden="true" className="text-pure-mat/40">
                        /
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => scrollToStream(category)}
                      className={
                        safeCategory === category
                          ? 'font-semibold text-pure-mat underline underline-offset-4'
                          : 'text-neutral-300 transition-colors duration-150 hover:text-pure-mat'
                      }
                    >
                      {category}
                    </button>
                  </span>
                ))}
                <span aria-hidden="true" className="text-pure-mat/40">
                  /
                </span>
                <button
                  type="button"
                  onClick={() => scrollToStream()}
                  className="inline-flex items-center gap-1.5 font-medium text-pure-mat transition-opacity duration-150 hover:opacity-80"
                >
                  <span>漫游展览</span>
                  <span aria-hidden="true" className="font-mono">
                    →
                  </span>
                </button>
              </div>
            </nav>
          )}
        </ViewportStage>
          </div>
        </div>
      </section>

      {/* Below-the-Fold Full Neutral Archival Exhibition Stream */}
      {!isPending && !isError && publicArtworks.length > 0 && (
        <main
          id="exhibition-stream"
          className="mx-auto max-w-6xl px-5 py-12 sm:px-6 sm:py-16"
        >
          <ArtworkGallery
            artworks={publicArtworks}
            selectedCategory={safeCategory}
            onCategoryChange={setSelectedCategory}
            onSelectArtwork={setSelectedArtwork}
          />
        </main>
      )}

      <ArtworkLightbox
        artwork={selectedArtwork}
        artworks={publicArtworks}
        onSelectArtwork={setSelectedArtwork}
        onClose={() => setSelectedArtwork(null)}
      />
    </div>
  );
}

interface ArtAppProps {
  queryClient?: QueryClient;
  transitionMs?: number;
}

export function ArtApp({ queryClient, transitionMs }: ArtAppProps) {
  const [client] = useState(() => queryClient ?? createHarborQueryClient());

  return (
    <QueryClientProvider client={client}>
      <TransitionProvider
        surface="art"
        exitDurationMs={transitionMs}
        enterDurationMs={transitionMs === 0 ? 0 : undefined}
      >
        <ArtGalleryShell />
      </TransitionProvider>
    </QueryClientProvider>
  );
}
