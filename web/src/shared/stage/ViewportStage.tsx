import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { cornersToSvgPoints, type QuadCorners } from '@/shared/stage/homography';

export interface CoverTransform {
  scale: number;
  renderedW: number;
  renderedH: number;
  offsetX: number;
  offsetY: number;
}

export interface StageMetrics extends CoverTransform {
  containerW: number;
  containerH: number;
  plateWidth: number;
  plateHeight: number;
  pointerYNormalized: number;
  reducedMotion: boolean;
}

export interface DebugQuad {
  id: string;
  corners: QuadCorners;
  label?: string;
}

export function computeCoverTransform(
  containerW: number,
  containerH: number,
  plateW: number,
  plateH: number,
): CoverTransform {
  const safeCW = Math.max(1, containerW);
  const safeCH = Math.max(1, containerH);
  const safePW = Math.max(1, plateW);
  const safePH = Math.max(1, plateH);
  const scale = Math.max(safeCW / safePW, safeCH / safePH);
  const renderedW = safePW * scale;
  const renderedH = safePH * scale;
  const offsetX = (safeCW - renderedW) / 2;
  const offsetY = (safeCH - renderedH) / 2;
  return { scale, renderedW, renderedH, offsetX, offsetY };
}

export function computeContainWidthTransform(
  containerW: number,
  plateW: number,
  plateH: number,
): CoverTransform {
  const safeCW = Math.max(1, containerW);
  const safePW = Math.max(1, plateW);
  const safePH = Math.max(1, plateH);
  const scale = safeCW / safePW;
  return {
    scale,
    renderedW: safeCW,
    renderedH: safePH * scale,
    offsetX: 0,
    offsetY: 0,
  };
}

export function isDebugOverlayEnabled(search?: string): boolean {
  const query =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  const params = new URLSearchParams(query);
  return params.get('debug') === '1';
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    setReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return reduced;
}

export function useFinePointer(): boolean {
  const [fine, setFine] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(pointer: fine)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(pointer: fine)');
    const onChange = (event: MediaQueryListEvent) => setFine(event.matches);
    setFine(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return fine;
}

interface ViewportStageProps {
  plateSrc: string;
  plateWidth: number;
  plateHeight: number;
  plateAlt: string;
  backdropColor?: string;
  mode?: 'cover' | 'contain-width';
  parallax?: boolean;
  debug?: boolean;
  debugQuads?: readonly DebugQuad[];
  className?: string;
  renderStageOverlay?: (metrics: StageMetrics) => ReactNode;
  renderSvgOverlay?: (metrics: StageMetrics) => ReactNode;
  children?: ReactNode;
}

export function ViewportStage({
  plateSrc,
  plateWidth,
  plateHeight,
  plateAlt,
  backdropColor = '#0B1E4D',
  mode = 'cover',
  parallax = false,
  debug,
  debugQuads = [],
  className,
  renderStageOverlay,
  renderSvgOverlay,
  children,
}: ViewportStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const finePointer = useFinePointer();
  const showDebug = debug !== undefined ? debug : isDebugOverlayEnabled();

  const [size, setSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : plateWidth,
    height:
      typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : plateHeight,
  }));
  const [parallaxOffset, setParallaxOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [pointerYNormalized, setPointerYNormalized] = useState<number>(0.5);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    };

    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }

    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const transform =
    mode === 'contain-width'
      ? computeContainWidthTransform(size.width, plateWidth, plateHeight)
      : computeCoverTransform(size.width, size.height, plateWidth, plateHeight);

  const metrics: StageMetrics = {
    ...transform,
    containerW: size.width,
    containerH: mode === 'contain-width' ? transform.renderedH : size.height,
    plateWidth,
    plateHeight,
    pointerYNormalized,
    reducedMotion,
  };

  const parallaxActive = parallax && finePointer && !reducedMotion && mode === 'cover';

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (event.clientX - rect.left) / rect.width;
    const ny = (event.clientY - rect.top) / rect.height;
    setPointerYNormalized(Math.min(1, Math.max(0, ny)));

    if (!parallaxActive) {
      if (parallaxOffset.x !== 0 || parallaxOffset.y !== 0) {
        setParallaxOffset({ x: 0, y: 0 });
      }
      return;
    }

    // Subtle +-6px architectural parallax with slight 1.012 overscan preventing edge reveal
    setParallaxOffset({
      x: (0.5 - nx) * 12,
      y: (0.5 - ny) * 12,
    });
  };

  const handlePointerLeave = () => {
    if (parallaxOffset.x !== 0 || parallaxOffset.y !== 0) {
      setParallaxOffset({ x: 0, y: 0 });
    }
  };

  const stageTransformStyle = parallaxActive
    ? `translate3d(${parallaxOffset.x.toFixed(2)}px, ${parallaxOffset.y.toFixed(2)}px, 0) scale(1.012)`
    : undefined;

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{
        backgroundColor: backdropColor,
        height: mode === 'contain-width' ? `${transform.renderedH}px` : undefined,
      }}
      className={cn(
        'relative w-full overflow-hidden rounded-none',
        mode === 'cover' ? 'h-dvh min-h-[540px]' : '',
        className,
      )}
    >
      <div
        data-stage-plane="true"
        style={{
          position: 'absolute',
          left: `${transform.offsetX}px`,
          top: `${transform.offsetY}px`,
          width: `${transform.renderedW}px`,
          height: `${transform.renderedH}px`,
          transform: stageTransformStyle,
          transition: parallaxActive
            ? 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)'
            : undefined,
        }}
      >
        <img
          src={plateSrc}
          alt={plateAlt}
          width={plateWidth}
          height={plateHeight}
          draggable={false}
          className="block h-full w-full select-none object-fill"
        />

        {renderStageOverlay && (
          <div className="absolute inset-0">{renderStageOverlay(metrics)}</div>
        )}

        {(renderSvgOverlay || (showDebug && debugQuads.length > 0)) && (
          <svg
            aria-hidden={!showDebug}
            viewBox={`0 0 ${plateWidth} ${plateHeight}`}
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
            {renderSvgOverlay?.(metrics)}
            {showDebug && debugQuads.length > 0 && (
              <g data-debug-wireframe="true">
                {debugQuads.map((quad) => (
                  <g key={quad.id}>
                    <polygon
                      data-debug-quad={quad.id}
                      points={cornersToSvgPoints(quad.corners, plateWidth, plateHeight)}
                      fill="rgba(255, 0, 128, 0.14)"
                      stroke="#FF0080"
                      strokeWidth="2"
                      vectorEffect="non-scaling-stroke"
                    />
                    {quad.corners.map(([nx, ny], idx) => (
                      <circle
                        key={idx}
                        cx={nx * plateWidth}
                        cy={ny * plateHeight}
                        r="4"
                        fill="#00FFAA"
                        stroke="#0A0A0C"
                        strokeWidth="1"
                      />
                    ))}
                    <text
                      x={quad.corners[0][0] * plateWidth + 6}
                      y={quad.corners[0][1] * plateHeight + 18}
                      fill="#00FFAA"
                      fontSize="13"
                      fontFamily="monospace"
                    >
                      {quad.label ?? quad.id}
                    </text>
                  </g>
                ))}
              </g>
            )}
          </svg>
        )}
      </div>

      {children}
    </div>
  );
}
