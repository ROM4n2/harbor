import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClientProvider, useQuery, type QueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import {
  ALL_CATEGORY,
  ArtworkGallery,
  filterPublicArtworks,
} from '@/features/artworks/ArtworkGallery';
import { ArtworkLightbox, type FocusStagePhase } from '@/features/artworks/ArtworkLightbox';
import { MobileArtWall } from '@/features/artworks/MobileArtWall';
import {
  computeCameraOriginPercent,
  quadCenter,
  quadToBoundingRect,
  type ArtworkFocusOrigin,
  type FocusRect,
} from '@/features/artworks/focusOrigin';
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
import {
  computeHomographyMatrix3d,
  denormalizeCorners,
  type QuadCorners,
} from '@/shared/stage/homography';
import type { ArtworkItem } from '@/shared/types/content';

const WALL_MULTIPLY_SHADE =
  'linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0) 42%, rgba(0, 0, 0, 0.22) 100%)';

const MUSEUM_FRAME_SHADOW =
  '0 2px 5px rgba(0, 0, 0, 0.85), 0 10px 24px rgba(0, 0, 0, 0.55)';

const WALL_SLOT_ORDER = [
  {
    key: 'slot_01_foreground_left',
    shortId: 'slot_01',
    padClass: 'p-7',
    matBg: '#F6F6F4',
    // True 3D physical frame proportion on the angled left corridor wall (~4:3 landscape)
    src: { width: 480, height: 360 },
  },
  {
    key: 'slot_02_midground_plinth',
    shortId: 'slot_02',
    padClass: 'p-5',
    matBg: '#F3F3F1',
    // True 3D physical frame proportion on the angled midground plinth (~4:5 portrait)
    src: { width: 300, height: 380 },
  },
  {
    key: 'slot_03_deep_center',
    shortId: 'slot_03',
    padClass: 'p-5',
    matBg: '#F0F0EE',
    // True 3D physical frame proportion on the straight-facing deep center wall (~1:1 square)
    src: { width: 300, height: 310 },
  },
] as const;

const MUSEUM_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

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

function readNaturalAspect(el: Element | null | undefined): number | undefined {
  const img = el?.querySelector('img');
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    return img.naturalWidth / img.naturalHeight;
  }
  return undefined;
}

interface ArtGalleryShellProps {
  transitionMs?: number;
}

function ArtGalleryShell({ transitionMs }: ArtGalleryShellProps) {
  const isCompact = useIsCompactViewport();
  const reducedMotion = usePrefersReducedMotion();
  const { lensDiveStyle } = useHarborTransition();

  const [activeWork, setActiveWork] = useState<ArtworkItem | null>(null);
  const [isFocused, setIsFocused] = useState<boolean>(false);
  const [focusSessionKey, setFocusSessionKey] = useState<number>(0);
  const [focusOrigin, setFocusOrigin] = useState<ArtworkFocusOrigin | null>(null);
  const [hiddenArtworkId, setHiddenArtworkId] = useState<string | null>(null);
  const [cameraOrigin, setCameraOrigin] = useState<string>('50% 50%');
  const [cameraDollyActive, setCameraDollyActive] = useState<boolean>(false);

  const [activeSlotIdx, setActiveSlotIdx] = useState<number>(0);
  const [selectedCategory, setSelectedCategory] = useState<string>(ALL_CATEGORY);

  const stageSectionRef = useRef<HTMLElement | null>(null);
  const latestStageMetricsRef = useRef<StageMetrics | null>(null);
  const wallButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const mobileFrameRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const archiveCardRefs = useRef<Map<string, HTMLElement>>(new Map());

  const { data, isPending, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['public-artworks'],
    queryFn: ({ signal }) => fetchPublicArtworks(signal),
  });

  const publicArtworks = useMemo(() => filterPublicArtworks(data?.items ?? []), [data?.items]);
  const featuredArtworks = useMemo(
    () => publicArtworks.slice(0, WALL_SLOT_ORDER.length),
    [publicArtworks],
  );
  const categories = useMemo(
    () => [ALL_CATEGORY, ...Array.from(new Set(publicArtworks.map((item) => item.category)))],
    [publicArtworks],
  );
  const safeCategory = categories.includes(selectedCategory) ? selectedCategory : ALL_CATEGORY;
  const mobileFilteredArtworks = useMemo(
    () =>
      safeCategory === ALL_CATEGORY
        ? publicArtworks
        : publicArtworks.filter((item) => item.category === safeCategory),
    [publicArtworks, safeCategory],
  );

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

  const registerMobileFrameRef = useCallback(
    (artworkId: string, el: HTMLButtonElement | null) => {
      if (el) {
        mobileFrameRefs.current.set(artworkId, el);
      } else {
        mobileFrameRefs.current.delete(artworkId);
      }
    },
    [],
  );

  const registerArchiveCardRef = useCallback((artworkId: string, el: HTMLElement | null) => {
    if (el) {
      archiveCardRefs.current.set(artworkId, el);
    } else {
      archiveCardRefs.current.delete(artworkId);
    }
  }, []);

  const captureUnscaledDesktopStage = useCallback((): {
    stageRect: FocusRect;
    planeRect: FocusRect;
  } | null => {
    const section = stageSectionRef.current;
    if (!section) return null;
    const sr = section.getBoundingClientRect();
    if (sr.width <= 0 || sr.height <= 0) return null;

    // Derive unscaled plane rect from outer unscaled <section> + ViewportStage metrics so rapid
    // clicks mid-exit NEVER read a skewed scaled plane rect.
    const m = latestStageMetricsRef.current;
    if (m && m.renderedW > 0 && m.renderedH > 0) {
      return {
        stageRect: { left: sr.left, top: sr.top, width: sr.width, height: sr.height },
        planeRect: {
          left: sr.left + m.offsetX,
          top: sr.top + m.offsetY,
          width: m.renderedW,
          height: m.renderedH,
        },
      };
    }

    const plane = section.querySelector<HTMLElement>('[data-stage-plane="true"]');
    if (!plane) return null;
    const pr = plane.getBoundingClientRect();
    if (pr.width <= 0) return null;
    return {
      stageRect: { left: sr.left, top: sr.top, width: sr.width, height: sr.height },
      planeRect: { left: pr.left, top: pr.top, width: pr.width, height: pr.height },
    };
  }, []);

  const buildWallSlotOrigin = useCallback(
    (
      slotIdx: number,
      artworkId: string,
      rects: { stageRect: FocusRect; planeRect: FocusRect } | null,
    ): ArtworkFocusOrigin | null => {
      const slotDef = WALL_SLOT_ORDER[slotIdx];
      if (!slotDef || !rects) return null;
      const spec = plate.wall_slots[slotDef.key];
      const [tl, tr, br, bl] = spec.corners;
      const quadCorners: QuadCorners = [
        [rects.planeRect.left + tl[0] * rects.planeRect.width, rects.planeRect.top + tl[1] * rects.planeRect.height],
        [rects.planeRect.left + tr[0] * rects.planeRect.width, rects.planeRect.top + tr[1] * rects.planeRect.height],
        [rects.planeRect.left + br[0] * rects.planeRect.width, rects.planeRect.top + br[1] * rects.planeRect.height],
        [rects.planeRect.left + bl[0] * rects.planeRect.width, rects.planeRect.top + bl[1] * rects.planeRect.height],
      ];
      return {
        rect: quadToBoundingRect(quadCorners),
        quadCorners,
        center: quadCenter(quadCorners),
        aspectRatio: readNaturalAspect(wallButtonRefs.current.get(artworkId)),
        source: 'wall-slot',
      };
    },
    [plate.wall_slots],
  );

  const getOriginForArtwork = useCallback(
    (artworkId: string): ArtworkFocusOrigin | null => {
      if (isCompact) {
        const el = mobileFrameRefs.current.get(artworkId);
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        return {
          rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          center: [rect.left + rect.width / 2, rect.top + rect.height / 2],
          aspectRatio: readNaturalAspect(el),
          source: 'mobile-wall',
        };
      }

      // Desktop: if artwork is hung on the concrete wall AND stage is visible in viewport, return exact unscaled perspective quad
      const wallIdx = featuredArtworks.findIndex((item) => item.id === artworkId);
      const baseRects = captureUnscaledDesktopStage();
      if (
        wallIdx >= 0 &&
        baseRects &&
        baseRects.stageRect.top < window.innerHeight * 0.75 &&
        baseRects.stageRect.top + baseRects.stageRect.height > window.innerHeight * 0.25
      ) {
        return buildWallSlotOrigin(wallIdx, artworkId, baseRects);
      }

      const cardEl = archiveCardRefs.current.get(artworkId);
      if (cardEl) {
        const rect = cardEl.getBoundingClientRect();
        return {
          rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          center: [rect.left + rect.width / 2, rect.top + rect.height / 2],
          aspectRatio: readNaturalAspect(cardEl),
          source: 'archive-card',
        };
      }

      return null;
    },
    [buildWallSlotOrigin, captureUnscaledDesktopStage, featuredArtworks, isCompact],
  );

  const openWallSlotFocus = (artwork: ArtworkItem, slotIdx: number) => {
    const baseRects = captureUnscaledDesktopStage();
    const origin = buildWallSlotOrigin(slotIdx, artwork.id, baseRects);
    if (origin && baseRects) {
      setCameraOrigin(computeCameraOriginPercent(origin.center, baseRects.stageRect));
      setCameraDollyActive(true);
    } else {
      setCameraDollyActive(false);
    }
    setFocusOrigin(origin);
    setActiveWork(artwork);
    setIsFocused(true);
    setFocusSessionKey((k) => k + 1);
  };

  const openFlatFocus = (artwork: ArtworkItem, origin?: ArtworkFocusOrigin) => {
    setCameraDollyActive(false);
    setFocusOrigin(origin ?? null);
    setActiveWork(artwork);
    setIsFocused(true);
    setFocusSessionKey((k) => k + 1);
  };

  const handleRequestClose = useCallback(() => {
    // Lock activeWork & cameraOrigin through the full 320ms exit flight; ONLY flip isFocused=false
    setIsFocused(false);
  }, []);

  const handleRevealOrigin = useCallback(() => {
    // Frame N handover: restore wall artwork opacity: 1 immediately BEFORE Frame N+1 unmounts FLIP cover
    setHiddenArtworkId(null);
  }, []);

  const handleFocusPhaseChange = useCallback(
    (nextPhase: FocusStagePhase, activeId: string | null) => {
      if (nextPhase === 'entering' || nextPhase === 'open') {
        setHiddenArtworkId(activeId);
      } else if (nextPhase === 'idle') {
        setHiddenArtworkId(null);
        setCameraDollyActive(false);
      }
    },
    [],
  );

  const handleFocusCloseComplete = useCallback(() => {
    setActiveWork(null);
    setIsFocused(false);
    setHiddenArtworkId(null);
    setCameraDollyActive(false);
  }, []);

  const scrollToStream = (category?: string) => {
    if (category) {
      setSelectedCategory(category);
    }
    const el = document.getElementById('exhibition-stream');
    el?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const focusTransitionMs = reducedMotion ? 120 : isFocused ? 380 : 320;

  // Permanent GPU compositor layer: ALWAYS translateZ(0) + willChange:'transform' (never transform:none, never blur)
  const desktopCameraZoomed = !isCompact && !reducedMotion && cameraDollyActive && isFocused;
  const desktopCameraStyle: React.CSSProperties = {
    transformOrigin: cameraOrigin,
    transform: desktopCameraZoomed ? 'scale(1.32) translateZ(0)' : 'scale(1) translateZ(0)',
    transition: reducedMotion
      ? 'none'
      : `transform ${isFocused ? 380 : 320}ms ${MUSEUM_EASE}`,
    willChange: 'transform',
  };

  const renderWallOverlay = (metrics: StageMetrics) => {
    latestStageMetricsRef.current = metrics;
    if (featuredArtworks.length === 0) return null;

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
          const isFocusedHidden = hiddenArtworkId === artwork.id;

          return (
            <button
              key={artwork.id}
              ref={(el) => {
                if (el) {
                  wallButtonRefs.current.set(artwork.id, el);
                } else {
                  wallButtonRefs.current.delete(artwork.id);
                }
              }}
              type="button"
              data-wall-slot={slotDef.shortId}
              aria-label={`查看作品 ${artwork.title}（${artwork.category} · ${artwork.year}）`}
              onMouseEnter={() => setActiveSlotIdx(idx)}
              onFocus={() => setActiveSlotIdx(idx)}
              onClick={() => openWallSlotFocus(artwork, idx)}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: `${slotDef.src.width}px`,
                height: `${slotDef.src.height}px`,
                transformOrigin: '0 0',
                transform: matrix,
                backgroundColor: slotDef.matBg,
                border: '1.5px solid #18181A',
                boxShadow: MUSEUM_FRAME_SHADOW,
                opacity: isFocusedHidden ? 0 : 1,
                animationDelay: `${idx * 75}ms`,
              }}
              className={`harbor-wall-mount group block overflow-hidden rounded-none ${slotDef.padClass} focus-visible:outline-2 focus-visible:outline-pure-mat`}
            >
              <div className="flex h-full w-full items-center justify-center overflow-hidden [container-type:size]">
                <div
                  data-mat-aperture="true"
                  className="relative inline-flex border border-black/15"
                >
                  <img
                    src={artwork.coverUrl}
                    alt={artwork.title}
                    className="block h-auto w-auto max-h-[calc(100cqh-2px)] max-w-[calc(100cqw-2px)] object-contain"
                  />
                  {/* Recessed thick archival matboard cutout inner bevel hugging actual image bounds */}
                  <span
                    aria-hidden="true"
                    style={{ boxShadow: 'inset 0 1px 2px rgba(0, 0, 0, 0.28)' }}
                    className="pointer-events-none absolute inset-0"
                  />
                </div>
              </div>
              {/* Subtle multiply top-light ambient falloff (clear upper highlight -> gentle bottom shade) */}
              <span
                aria-hidden="true"
                data-wall-spotlight="true"
                style={{
                  backgroundImage: WALL_MULTIPLY_SHADE,
                  mixBlendMode: 'multiply',
                }}
                className="pointer-events-none absolute inset-0"
              />
            </button>
          );
        })}

        {/* Crisp 0-degree museum title plaque smoothly gliding on GPU transform (desktop) */}
        {activeArtwork && activeCorners && (
          <button
            type="button"
            data-art-plaque="true"
            onClick={() => openWallSlotFocus(activeArtwork, safeActiveIdx)}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              opacity: isFocused ? 0 : 1,
              transform: `translate3d(${plaqueX}px, ${plaqueY}px, 0)`,
              transition: reducedMotion
                ? 'none'
                : 'transform 380ms var(--ease-cinema), opacity 220ms var(--ease-stage), border-color 150ms var(--ease-kiln), background-color 150ms var(--ease-kiln), color 150ms var(--ease-kiln)',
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
    if (!activeWallSlot || isFocused) return null;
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

  const lightboxArtworks = isCompact ? mobileFilteredArtworks : publicArtworks;

  return (
    <div
      data-art-root="true"
      className="neutral-surface min-h-screen bg-gallery-void text-pure-mat"
    >
      {isCompact ? (
        /* Mobile (< 768px): Straight-On Fair-Faced Concrete Gallery Wall (matches art-mobile-ref.jpg) */
        <MobileArtWall
          artworks={mobileFilteredArtworks}
          allCount={publicArtworks.length}
          categories={categories}
          selectedCategory={safeCategory}
          onCategoryChange={setSelectedCategory}
          isPending={isPending}
          isError={isError}
          isFetching={isFetching}
          errorMessage={errorMessage}
          onRetry={() => void refetch()}
          focusActive={isFocused}
          focusTransitionMs={focusTransitionMs}
          hiddenArtworkId={hiddenArtworkId}
          registerFrameRef={registerMobileFrameRef}
          onSelectArtwork={(item, origin) => openFlatFocus(item, origin)}
        />
      ) : (
        /* Desktop (>= 768px): BERTH 02 Concrete Corridor Hall + Permanent GPU Dolly + Opacity Dimmer */
        <>
          <section
            ref={stageSectionRef}
            aria-label="BERTH 02 清水混凝土美术馆展厅"
            className="relative overflow-hidden bg-concrete-base"
          >
            <div data-lens-stage="true" style={lensDiveStyle}>
              <div className="harbor-lens-enter">
                <div data-art-camera="true" style={desktopCameraStyle}>
                  <ViewportStage
                    plateSrc={`/${plate.file}`}
                    plateWidth={plate.width}
                    plateHeight={plate.height}
                    plateAlt="Harbor BERTH 02 清水混凝土美术馆长廊"
                    backdropColor="#1A1A1A"
                    mode="cover"
                    debugQuads={debugQuads}
                    renderStageOverlay={renderWallOverlay}
                    renderSvgOverlay={renderWallSvgOverlay}
                  >
                    <div
                      style={{
                        opacity: isFocused ? 0 : 1,
                        transition: `opacity ${focusTransitionMs}ms ${MUSEUM_EASE}`,
                      }}
                      className="pointer-events-none absolute inset-x-0 top-0 z-30"
                    >
                      <HarborTopBar
                        activeRoute="art"
                        tone="neutral"
                        showSpaceLink={false}
                        useApexRouter={false}
                      />
                    </div>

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
                          <p className="text-base font-medium text-pure-mat">
                            暂无公开作品，敬请期待。
                          </p>
                          <p className="mt-2 font-mono text-xs tracking-[0.08em] text-neutral-400">
                            LIVE GALLERY · 0 ITEMS PUBLISHED
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Bottom Centered Neutral Museum Control Bar matching art-desktop-ref.jpg */}
                    {!isPending && !isError && publicArtworks.length > 0 && (
                      <nav
                        aria-label="展厅导览控制条"
                        style={{
                          opacity: isFocused ? 0 : 1,
                          transition: `opacity ${focusTransitionMs}ms ${MUSEUM_EASE}`,
                        }}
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
            </div>
          </section>

          {/* Permanent always-mounted GPU gallery dimmer (strictly opacity 0 <-> 0.72, zero filter:blur flicker) */}
          <div
            aria-hidden="true"
            data-art-dimmer="true"
            data-focus-fade="true"
            style={{
              opacity: isFocused ? 0.72 : 0,
              pointerEvents: 'none',
              transform: 'translateZ(0)',
              willChange: 'opacity',
              transition: reducedMotion
                ? 'opacity 120ms linear'
                : `opacity ${focusTransitionMs}ms ${MUSEUM_EASE}`,
            }}
            className="fixed inset-0 z-40 bg-lightbox-bg"
          />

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
                hiddenArtworkId={hiddenArtworkId}
                registerCardRef={registerArchiveCardRef}
                onSelectArtwork={(item, origin) => openFlatFocus(item, origin)}
              />
            </main>
          )}
        </>
      )}

      <ArtworkLightbox
        artwork={activeWork}
        isOpen={isFocused}
        sessionKey={focusSessionKey}
        artworks={lightboxArtworks}
        origin={focusOrigin}
        getOriginForArtwork={getOriginForArtwork}
        onSelectArtwork={(nextItem) => setActiveWork(nextItem)}
        onPhaseChange={handleFocusPhaseChange}
        onRequestClose={handleRequestClose}
        onRevealOrigin={handleRevealOrigin}
        onClose={handleFocusCloseComplete}
        externalDimmer={!isCompact}
        transitionMs={transitionMs}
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
        <ArtGalleryShell transitionMs={transitionMs} />
      </TransitionProvider>
    </QueryClientProvider>
  );
}
