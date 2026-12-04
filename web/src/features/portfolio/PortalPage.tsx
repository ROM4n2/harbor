import { useEffect, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { HarborTopBar } from '@/shared/stage/HarborTopBar';
import { TransitionLink, useHarborTransition } from '@/shared/stage/TransitionContext';
import {
  ViewportStage,
  useFinePointer,
  usePrefersReducedMotion,
  type DebugQuad,
  type StageMetrics,
} from '@/shared/stage/ViewportStage';
import { HARBOR_URLS, geometryManifest } from '@/shared/stage/geometry';
import {
  computeHomographyMatrix3d,
  cornersToSvgPoints,
  denormalizeCorners,
  type Point2D,
} from '@/shared/stage/homography';

type BerthId = 'cv' | 'art';

const WATER_RULER_MARKS = Array.from({ length: 31 }, (_, i) => 300 - i * 10);

function useIsMobileViewport(): boolean {
  const [mobile, setMobile] = useState<boolean>(() => {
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
    const onChange = (event: MediaQueryListEvent) => setMobile(event.matches);
    setMobile(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return mobile;
}

function buildDoglegPolyline(
  start: Point2D,
  dockX: number,
  dockY: number,
  plateW: number,
  plateH: number,
): { points: string; length: number } {
  const sx = start[0] * plateW;
  const sy = start[1] * plateH;
  const dx = dockX * plateW;
  const dy = dockY * plateH;
  const deltaX = Math.abs(dx - sx);
  const kneeY = Math.min(dy - 14, sy + Math.max(deltaX * 0.82, 24));
  const seg1 = Math.hypot(dx - sx, kneeY - sy);
  const seg2 = Math.abs(dy - kneeY);
  return {
    points: `${sx.toFixed(1)},${sy.toFixed(1)} ${dx.toFixed(1)},${kneeY.toFixed(1)} ${dx.toFixed(1)},${dy.toFixed(1)}`,
    length: Math.ceil(seg1 + seg2 + 12),
  };
}

function ArtScreenArtworkSvg({ side }: { side: 'front' | 'side' }) {
  if (side === 'front') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 360 240"
        preserveAspectRatio="none"
        className="block h-full w-full"
      >
        <rect width="360" height="240" fill="#1E3FAE" />
        {/* Sweeping magenta & cyan kinetic visual planes matching reference plate */}
        <path
          d="M-20 40 C55 -10, 120 35, 110 105 C100 165, 35 190, 65 250 L-20 250 Z"
          fill="#F000A8"
        />
        <path
          d="M65 -10 C130 25, 195 10, 235 65 C270 112, 215 170, 145 162 C95 156, 130 98, 95 62 Z"
          fill="#00E5FF"
        />
        <path
          d="M155 -10 C225 18, 290 -5, 370 30 L370 250 L195 250 C205 180, 255 155, 225 110 C200 72, 135 55, 155 -10 Z"
          fill="#FF00A8"
        />
        <path
          d="M45 140 C95 95, 175 112, 200 175 C215 212, 175 245, 115 248 C65 250, 12 195, 45 140 Z"
          fill="#1B45D6"
        />
        <path
          d="M205 240 L265 145 L282 152 L228 240 Z M245 240 L300 155 L317 162 L268 240 Z M285 240 L338 165 L354 172 L308 240 Z"
          fill="#0B1E4D"
          opacity="0.88"
        />
        <path
          d="M125 65 C155 48, 198 62, 190 94 C182 124, 142 128, 120 102 Z"
          fill="#1637A6"
        />
        <path
          d="M275 88 C312 62, 365 78, 365 130 L365 205 C330 205, 290 185, 275 150 Z"
          fill="#00D9F5"
          opacity="0.92"
        />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 240"
      preserveAspectRatio="none"
      className="block h-full w-full"
    >
      <rect width="220" height="240" fill="#1A39B2" />
      <path
        d="M-10 15 C65 30, 130 -5, 230 35 L230 165 C155 190, 85 150, -10 175 Z"
        fill="#E800A4"
      />
      <path
        d="M-10 80 C45 55, 115 95, 130 150 C145 200, 75 245, -10 245 Z"
        fill="#00D8F5"
        opacity="0.9"
      />
      <path
        d="M95 145 C145 120, 200 140, 230 190 L230 245 L70 245 Z"
        fill="#1E3FAE"
      />
      {/* Subtle shading for the architectural corner turn */}
      <rect width="220" height="240" fill="rgba(11, 30, 77, 0.24)" />
    </svg>
  );
}

export function PortalPage() {
  const isMobile = useIsMobileViewport();
  const [activeBerth, setActiveBerth] = useState<BerthId | null>(null);
  const { lensDiveStyle } = useHarborTransition();

  const plateKey = isMobile ? 'home-mobile' : 'home-desktop';
  const plate = geometryManifest.plates[plateKey];
  const { berth_01_upper_screen, berth_02_lower_front_face, berth_02_lower_side_face } =
    plate.hotspots;

  const debugQuads: DebugQuad[] = [
    { id: 'berth_01_upper', corners: berth_01_upper_screen.corners, label: 'CV / 01' },
    { id: 'berth_02_front', corners: berth_02_lower_front_face.corners, label: 'ART FRONT' },
    { id: 'berth_02_side', corners: berth_02_lower_side_face.corners, label: 'ART SIDE' },
  ];

  // Dock height used to pin SVG polyline bottom nodes flush to the dock's top hairline
  const dockHeightPx = isMobile ? 129 : 76;

  const computeDockTopNormalizedY = (metrics: StageMetrics): number => {
    const dockTopContainerY = metrics.containerH - dockHeightPx - 1;
    const raw = (dockTopContainerY - metrics.offsetY) / metrics.renderedH;
    return Math.min(0.98, Math.max(0.55, raw));
  };

  const renderStageOverlay = (metrics: StageMetrics) => {
    const cvSrc = { width: 320, height: 420 };
    const artFrontSrc = { width: 360, height: 240 };
    const artSideSrc = { width: 220, height: 240 };

    const cvMatrix = computeHomographyMatrix3d(
      cvSrc,
      denormalizeCorners(berth_01_upper_screen.corners, metrics.renderedW, metrics.renderedH),
    );
    const artFrontMatrix = computeHomographyMatrix3d(
      artFrontSrc,
      denormalizeCorners(berth_02_lower_front_face.corners, metrics.renderedW, metrics.renderedH),
    );
    const artSideMatrix = computeHomographyMatrix3d(
      artSideSrc,
      denormalizeCorners(berth_02_lower_side_face.corners, metrics.renderedW, metrics.renderedH),
    );

    const cvActive = activeBerth === 'cv';
    const artActive = activeBerth === 'art';
    const cvDimmed = activeBerth === 'art';
    const artDimmed = activeBerth === 'cv';

    return (
      <>
        {cvMatrix && (
          <TransitionLink
            to="/cv"
            targetSurface="cv"
            lensOrigin="52% 33%"
            aria-label="BERTH 01 — 工程与架构 /CV 建筑主屏"
            onMouseEnter={() => setActiveBerth('cv')}
            onMouseLeave={() => setActiveBerth(null)}
            onFocus={() => setActiveBerth('cv')}
            onBlur={() => setActiveBerth(null)}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: `${cvSrc.width}px`,
              height: `${cvSrc.height}px`,
              transformOrigin: '0 0',
              transform: cvMatrix,
              animationDelay: '90ms',
              transition: 'opacity 280ms var(--ease-cinema), filter 280ms var(--ease-cinema)',
            }}
            className={cn(
              'harbor-screen-enter group block overflow-hidden rounded-none bg-cobalt-run text-pure-mat focus-visible:outline-2 focus-visible:outline-pure-mat',
              cvActive && 'z-20 brightness-115',
              cvDimmed && 'opacity-58',
            )}
          >
            {/* Subtle living architectural telemetry scanline beam sweeping full 420px screen height */}
            <div
              data-cv-scanline="true"
              aria-hidden="true"
              className="harbor-scanline-beam pointer-events-none absolute inset-0 flex items-start"
            >
              <div className="h-7 w-full border-b border-pure-mat/45 bg-pure-mat/10" />
            </div>
            {/* Inner architectural blueprint hairlines matching reference */}
            <svg
              aria-hidden="true"
              viewBox="0 0 320 420"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <rect
                x="10"
                y="10"
                width="300"
                height="400"
                fill="none"
                stroke="rgba(255,255,255,0.42)"
                strokeWidth="1.5"
              />
              <line
                x1="10"
                y1="230"
                x2="310"
                y2="230"
                stroke="rgba(255,255,255,0.42)"
                strokeWidth="1.2"
              />
              <line
                x1="168"
                y1="145"
                x2="168"
                y2="410"
                stroke="rgba(255,255,255,0.38)"
                strokeWidth="1.2"
              />
              <line
                x1="310"
                y1="10"
                x2="10"
                y2="410"
                stroke="rgba(255,255,255,0.52)"
                strokeWidth="1.2"
              />
            </svg>

            <div className="relative flex h-full flex-col justify-start px-5 pt-4 select-none">
              <div className="flex items-baseline gap-2 font-display text-[88px] font-bold leading-[0.88] tracking-[-0.03em] text-pure-mat">
                <span>CV</span>
                <span className="font-light opacity-90">/</span>
              </div>
              <p className="mt-3 font-sans text-[44px] font-bold leading-[1.08] tracking-[-0.02em] text-pure-mat">
                工程架构
              </p>
            </div>
          </TransitionLink>
        )}

        {artFrontMatrix && (
          <TransitionLink
            href={HARBOR_URLS.art}
            targetSurface="art"
            lensOrigin="54% 64%"
            aria-label="BERTH 02 — 视觉作品集 ART. 建筑主屏"
            onMouseEnter={() => setActiveBerth('art')}
            onMouseLeave={() => setActiveBerth(null)}
            onFocus={() => setActiveBerth('art')}
            onBlur={() => setActiveBerth(null)}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: `${artFrontSrc.width}px`,
              height: `${artFrontSrc.height}px`,
              transformOrigin: '0 0',
              transform: artFrontMatrix,
              animationDelay: '180ms',
              transition: 'opacity 280ms var(--ease-cinema), filter 280ms var(--ease-cinema)',
            }}
            className={cn(
              'harbor-screen-enter block overflow-hidden rounded-none focus-visible:outline-2 focus-visible:outline-pure-mat',
              artActive && 'z-20 brightness-110',
              artDimmed && 'opacity-58',
            )}
          >
            <ArtScreenArtworkSvg side="front" />
          </TransitionLink>
        )}

        {artSideMatrix && (
          <TransitionLink
            href={HARBOR_URLS.art}
            targetSurface="art"
            lensOrigin="54% 64%"
            tabIndex={-1}
            aria-hidden="true"
            onMouseEnter={() => setActiveBerth('art')}
            onMouseLeave={() => setActiveBerth(null)}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: `${artSideSrc.width}px`,
              height: `${artSideSrc.height}px`,
              transformOrigin: '0 0',
              transform: artSideMatrix,
              animationDelay: '180ms',
              transition: 'opacity 280ms var(--ease-cinema), filter 280ms var(--ease-cinema)',
            }}
            className={cn(
              'harbor-screen-enter block overflow-hidden rounded-none',
              artActive && 'z-20 brightness-110',
              artDimmed && 'opacity-58',
            )}
          >
            <ArtScreenArtworkSvg side="side" />
            <div className="absolute inset-0 flex flex-col justify-start px-3.5 pt-3 select-none">
              <div className="font-display text-[56px] font-bold leading-[0.9] tracking-[-0.02em] text-pure-mat">
                ART.<span className="font-light">/</span>
              </div>
              <p className="mt-1.5 font-sans text-[32px] font-bold leading-[1.1] tracking-[-0.02em] text-pure-mat">
                视觉作品集
              </p>
            </div>
          </TransitionLink>
        )}
      </>
    );
  };

  const renderSvgOverlay = (metrics: StageMetrics) => {
    const dockY = computeDockTopNormalizedY(metrics);
    const cvPoly = buildDoglegPolyline(
      berth_01_upper_screen.callout_anchor,
      berth_01_upper_screen.dock_anchor[0],
      dockY,
      metrics.plateWidth,
      metrics.plateHeight,
    );
    const artPoly = buildDoglegPolyline(
      berth_02_lower_front_face.callout_anchor,
      berth_02_lower_front_face.dock_anchor[0],
      dockY,
      metrics.plateWidth,
      metrics.plateHeight,
    );

    const cvStartX = berth_01_upper_screen.callout_anchor[0] * metrics.plateWidth;
    const cvStartY = berth_01_upper_screen.callout_anchor[1] * metrics.plateHeight;
    const cvEndX = berth_01_upper_screen.dock_anchor[0] * metrics.plateWidth;
    const cvEndY = dockY * metrics.plateHeight;

    const artStartX = berth_02_lower_front_face.callout_anchor[0] * metrics.plateWidth;
    const artStartY = berth_02_lower_front_face.callout_anchor[1] * metrics.plateHeight;
    const artEndX = berth_02_lower_front_face.dock_anchor[0] * metrics.plateWidth;
    const artEndY = dockY * metrics.plateHeight;

    const cvActive = activeBerth === 'cv';
    const artActive = activeBerth === 'art';
    const maskId = `portal-spotlight-mask-${plateKey}`;

    return (
      <>
        {/* 3-point spotlight veil dimming non-target architectural zones */}
        <defs>
          <mask id={maskId}>
            <rect width={metrics.plateWidth} height={metrics.plateHeight} fill="white" />
            {cvActive && (
              <polygon
                points={cornersToSvgPoints(
                  berth_01_upper_screen.corners,
                  metrics.plateWidth,
                  metrics.plateHeight,
                )}
                fill="black"
              />
            )}
            {artActive && (
              <>
                <polygon
                  points={cornersToSvgPoints(
                    berth_02_lower_front_face.corners,
                    metrics.plateWidth,
                    metrics.plateHeight,
                  )}
                  fill="black"
                />
                <polygon
                  points={cornersToSvgPoints(
                    berth_02_lower_side_face.corners,
                    metrics.plateWidth,
                    metrics.plateHeight,
                  )}
                  fill="black"
                />
              </>
            )}
          </mask>
        </defs>

        <rect
          width={metrics.plateWidth}
          height={metrics.plateHeight}
          fill="#0B1E4D"
          mask={`url(#${maskId})`}
          style={{
            opacity: activeBerth ? 0.42 : 0,
            transition: 'opacity 240ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />

        {/* Resting engineering callout polylines */}
        <polyline
          points={cvPoly.points}
          fill="none"
          stroke={cvActive ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.68)'}
          strokeWidth="1.25"
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          points={artPoly.points}
          fill="none"
          stroke={artActive ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.68)'}
          strokeWidth="1.25"
          vectorEffect="non-scaling-stroke"
        />

        {/* Animated 260ms stroke-dashoffset highlight sweep (scaled to CSS px for non-scaling-stroke) */}
        <polyline
          data-callout-highlight="cv"
          points={cvPoly.points}
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          vectorEffect="non-scaling-stroke"
          strokeDasharray={Math.ceil(cvPoly.length * metrics.scale + 40)}
          strokeDashoffset={cvActive ? 0 : Math.ceil(cvPoly.length * metrics.scale + 40)}
          style={{
            transition: 'stroke-dashoffset 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
        <polyline
          data-callout-highlight="art"
          points={artPoly.points}
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          vectorEffect="non-scaling-stroke"
          strokeDasharray={Math.ceil(artPoly.length * metrics.scale + 40)}
          strokeDashoffset={artActive ? 0 : Math.ceil(artPoly.length * metrics.scale + 40)}
          style={{
            transition: 'stroke-dashoffset 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />

        {/* Precision square anchor nodes */}
        <rect x={cvStartX - 2.5} y={cvStartY - 2.5} width="5" height="5" fill="#FFFFFF" />
        <rect x={cvEndX - 2.5} y={cvEndY - 2.5} width="5" height="5" fill="#FFFFFF" />
        <rect x={artStartX - 2.5} y={artStartY - 2.5} width="5" height="5" fill="#FFFFFF" />
        <rect x={artEndX - 2.5} y={artEndY - 2.5} width="5" height="5" fill="#FFFFFF" />
      </>
    );
  };

  return (
    <main
      data-portal-root="true"
      data-active-berth={activeBerth ?? ''}
      className="relative h-dvh w-full overflow-hidden rounded-none bg-glassy-sapphire text-pure-mat"
    >
      <div data-lens-stage="true" style={lensDiveStyle} className="h-full w-full">
        <div className="harbor-lens-enter h-full w-full">
      <ViewportStage
        plateSrc={`/${plate.file}`}
        plateWidth={plate.width}
        plateHeight={plate.height}
        plateAlt="Harbor 港湾航站楼立面与双泊位主屏幕"
        backdropColor="#0B1E4D"
        parallax={!isMobile}
        debugQuads={debugQuads}
        renderStageOverlay={renderStageOverlay}
        renderSvgOverlay={renderSvgOverlay}
      >
        {/* Top bar: Desktop full HarborTopBar; Mobile clean HARBOR + 31°N + low-key SPACE. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
          {isMobile ? (
            <header className="pointer-events-auto px-4 pt-3.5 pb-2">
              <div className="flex items-center justify-between gap-3">
                <TransitionLink
                  to="/"
                  targetSurface="home"
                  aria-label="HARBOR 首页"
                  className="font-display text-[24px] font-bold uppercase leading-none tracking-[-0.03em] text-pure-mat"
                >
                  HARBOR
                </TransitionLink>
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-xs tracking-[0.08em] text-pure-mat/90">
                    31°N
                  </span>
                  <TransitionLink
                    href={HARBOR_URLS.space}
                    targetSurface="space"
                    lensOrigin="88% 8%"
                    className="rounded-none border border-pure-mat/50 bg-glassy-sapphire/45 px-2.5 py-1 font-display text-xs font-bold uppercase tracking-[0.06em] text-pure-mat/85 transition-colors duration-150 hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black"
                  >
                    SPACE.
                  </TransitionLink>
                </div>
              </div>
              <div aria-hidden="true" className="mt-2.5 h-px w-full bg-pure-mat/55" />
            </header>
          ) : (
            <HarborTopBar
              coordinate="31°N / BERTH 01—02"
              activeRoute="home"
              tone="cobalt"
              showSpaceLink={true}
              useApexRouter={true}
              activeBerthHighlight={activeBerth}
              onBerthFocus={setActiveBerth}
            />
          )}
        </div>

        {/* Desktop-only left maritime water-level depth ruler */}
        {!isMobile && <WaterLevelRuler />}

        {/* Bottom Architectural Berth Dock */}
        <nav
          aria-label="双泊位快捷入口"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          className="harbor-dock-enter pointer-events-auto absolute inset-x-0 bottom-0 z-30 border-t border-pure-mat/28 bg-glassy-sapphire/88 backdrop-blur-[2px]"
        >
          <div className="grid grid-cols-1 divide-y divide-pure-mat/25 md:grid-cols-2 md:divide-x md:divide-y-0">
            <TransitionLink
              to="/cv"
              targetSurface="cv"
              lensOrigin="52% 33%"
              onMouseEnter={() => setActiveBerth('cv')}
              onMouseLeave={() => setActiveBerth(null)}
              onFocus={() => setActiveBerth('cv')}
              onBlur={() => setActiveBerth(null)}
              className={cn(
                'group flex min-h-[64px] items-center justify-between gap-3 rounded-none px-5 py-4 transition-colors duration-150 ease-[var(--ease-kiln)] md:h-[76px] md:px-7',
                activeBerth === 'cv'
                  ? 'bg-cobalt-run/35 text-pure-mat'
                  : 'hover:bg-cobalt-run/25',
              )}
            >
              <span className="flex flex-wrap items-center gap-2 text-base font-medium tracking-[0.01em] text-pure-mat sm:text-lg">
                <span className="font-mono text-sm font-semibold tracking-[0.05em] sm:text-base">
                  BERTH 01
                </span>
                <span aria-hidden="true" className="opacity-70">
                  —
                </span>
                <span>工程与架构</span>
                <span className="rounded-none bg-pure-mat px-2 py-0.5 font-mono text-xs font-bold tracking-[0.04em] text-ink-black md:bg-transparent md:px-0 md:text-base md:font-normal md:text-pure-mat">
                  /CV
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-4">
                <span
                  aria-hidden="true"
                  className={cn(
                    'harbor-beacon h-2.5 w-2.5 rounded-none bg-cobalt-run transition-transform duration-150',
                    activeBerth === 'cv' && 'scale-125 bg-pure-mat',
                  )}
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    'inline-block font-mono text-lg leading-none transition-transform duration-200 ease-[var(--ease-cinema)]',
                    activeBerth === 'cv' && 'translate-x-[4px] -translate-y-[4px]',
                  )}
                >
                  ↗
                </span>
              </span>
            </TransitionLink>

            <TransitionLink
              href={HARBOR_URLS.art}
              targetSurface="art"
              lensOrigin="54% 64%"
              onMouseEnter={() => setActiveBerth('art')}
              onMouseLeave={() => setActiveBerth(null)}
              onFocus={() => setActiveBerth('art')}
              onBlur={() => setActiveBerth(null)}
              className={cn(
                'group flex min-h-[64px] items-center justify-between gap-3 rounded-none px-5 py-4 transition-colors duration-150 ease-[var(--ease-kiln)] md:h-[76px] md:px-7',
                activeBerth === 'art'
                  ? 'bg-pure-mat/15 text-pure-mat'
                  : 'hover:bg-pure-mat/10',
              )}
            >
              <span className="flex flex-wrap items-center gap-2 text-base font-medium tracking-[0.01em] text-pure-mat sm:text-lg">
                <span className="font-mono text-sm font-semibold tracking-[0.05em] sm:text-base">
                  BERTH 02
                </span>
                <span aria-hidden="true" className="opacity-70">
                  —
                </span>
                <span>视觉作品集</span>
                <span className="rounded-none bg-pure-mat px-2 py-0.5 font-display text-sm font-bold tracking-[0.04em] text-ink-black">
                  ART.
                </span>
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  'inline-block shrink-0 font-mono text-lg leading-none transition-transform duration-200 ease-[var(--ease-cinema)]',
                  activeBerth === 'art' && 'translate-x-[4px] -translate-y-[4px]',
                )}
              >
                ↗
              </span>
            </TransitionLink>
          </div>
        </nav>
      </ViewportStage>
        </div>
      </div>
    </main>
  );
}

function WaterLevelRuler() {
  const finePointer = useFinePointer();
  const reducedMotion = usePrefersReducedMotion();
  const [cursorRatio, setCursorRatio] = useState(0.5);

  useEffect(() => {
    if (typeof window === 'undefined' || !finePointer || reducedMotion) return;

    const onMove = (event: PointerEvent) => {
      if (window.innerHeight <= 0) return;
      const ratio = Math.min(1, Math.max(0, event.clientY / window.innerHeight));
      setCursorRatio(ratio);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [finePointer, reducedMotion]);

  return (
    <aside
      aria-hidden="true"
      className="pointer-events-none absolute top-[84px] bottom-[92px] left-2.5 z-20 hidden w-8 flex-col justify-between select-none md:flex"
    >
      <div className="relative h-full w-full border-l border-pure-mat/45">
        {WATER_RULER_MARKS.map((mark, idx) => {
          const topPct = (idx / (WATER_RULER_MARKS.length - 1)) * 100;
          const major = mark % 20 === 0;
          return (
            <div
              key={mark}
              style={{ top: `${topPct}%` }}
              className="absolute left-0 flex -translate-y-1/2 items-center gap-1"
            >
              <span
                className={cn(
                  'block h-px bg-pure-mat/70',
                  major ? 'w-2.5' : 'w-1.5 opacity-60',
                )}
              />
              {major && (
                <span className="font-mono text-[8px] leading-none text-pure-mat/65">
                  {String(mark).padStart(3, '0')}
                </span>
              )}
            </div>
          );
        })}

        {/* Active Y-axis depth cursor */}
        <div
          data-water-ruler-cursor="true"
          style={{
            top: `${(cursorRatio * 100).toFixed(2)}%`,
            transition: reducedMotion ? undefined : 'top 150ms cubic-bezier(0.2, 0, 0, 1)',
          }}
          className="absolute -left-[3px] flex -translate-y-1/2 items-center gap-1"
        >
          <span className="block h-1.5 w-4 bg-cobalt-run ring-1 ring-pure-mat" />
        </div>
      </div>
    </aside>
  );
}
