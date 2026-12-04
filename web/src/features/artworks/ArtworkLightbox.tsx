import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  IDENTITY_AFFINE,
  IDENTITY_MATRIX_3D,
  computeFlipStartTransform,
  computeTargetFrameRect,
  isOriginInViewport,
  type ArtworkFocusOrigin,
  type FocusRect,
} from '@/features/artworks/focusOrigin';
import { usePrefersReducedMotion } from '@/shared/stage/ViewportStage';
import type { ArtworkItem } from '@/shared/types/content';

export type FocusStagePhase = 'idle' | 'entering' | 'open' | 'exiting';

export interface ArtworkLightboxProps {
  artwork: ArtworkItem | null;
  /** Explicit open boolean decoupled from `artwork` so parent keeps `activeWork` locked through exit. */
  isOpen?: boolean;
  /** Monotonic counter incremented on each fresh open so rapid reopen mid-exit starts cleanly. */
  sessionKey?: number;
  artworks?: readonly ArtworkItem[];
  origin?: ArtworkFocusOrigin | null;
  getOriginForArtwork?: (artworkId: string) => ArtworkFocusOrigin | null;
  onSelectArtwork?: (artwork: ArtworkItem) => void;
  onPhaseChange?: (phase: FocusStagePhase, activeArtworkId: string | null) => void;
  /** Fired immediately when user requests close (parent flips `isFocused = false`, keeps `activeWork`). */
  onRequestClose?: () => void;
  /** Fired on Frame N when exit FLIP lands so wall artwork restores `opacity: 1` before Frame N+1 unmount. */
  onRevealOrigin?: () => void;
  onClose: () => void;
  /** When true, parent renders a permanent GPU opacity dimmer so lightbox backdrop is transparent click-only. */
  externalDimmer?: boolean;
  /** Optional animation duration override (e.g. 0 for synchronous unit tests). */
  transitionMs?: number;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.5;
const DOUBLE_TAP_ZOOM = 2.25;
const ENTER_DURATION_MS = 380;
const EXIT_DURATION_MS = 320;
const REDUCED_FADE_MS = 120;
const CAPTION_DELAY_MS = 80;
const MUSEUM_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

function clampZoom(next: number): number {
  return Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next)) * 100) / 100;
}

function getViewportSize(): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800 };
  }
  return {
    width: window.innerWidth || 1280,
    height: window.innerHeight || 800,
  };
}

function touchDistance(t1: React.Touch, t2: React.Touch): number {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

interface TouchGestureState {
  mode: 'none' | 'swipe' | 'pinch' | 'pan';
  startX: number;
  startY: number;
  axis: 'none' | 'x' | 'y';
  pinchStartDist: number;
  pinchStartZoom: number;
  panStartX: number;
  panStartY: number;
}

export function ArtworkLightbox({
  artwork,
  isOpen,
  sessionKey = 0,
  artworks,
  origin = null,
  getOriginForArtwork,
  onSelectArtwork,
  onPhaseChange,
  onRequestClose,
  onRevealOrigin,
  onClose,
  externalDimmer = false,
  transitionMs,
}: ArtworkLightboxProps) {
  const effectiveOpen = isOpen !== undefined ? isOpen && Boolean(artwork) : Boolean(artwork);
  const reducedMotion = usePrefersReducedMotion();

  const enterMs =
    transitionMs !== undefined ? transitionMs : reducedMotion ? REDUCED_FADE_MS : ENTER_DURATION_MS;
  const exitMs =
    transitionMs !== undefined ? transitionMs : reducedMotion ? REDUCED_FADE_MS : EXIT_DURATION_MS;
  const captionDelayMs =
    transitionMs === 0 || reducedMotion ? 0 : CAPTION_DELAY_MS;

  const [renderedArtwork, setRenderedArtwork] = useState<ArtworkItem | null>(artwork);
  const [phase, setPhase] = useState<FocusStagePhase>(artwork ? 'entering' : 'idle');
  const [targetRect, setTargetRect] = useState<FocusRect>(() => {
    const vp = getViewportSize();
    return computeTargetFrameRect(vp.width, vp.height, origin?.aspectRatio ?? 4 / 3, vp.width < 768);
  });
  const [flightTransform, setFlightTransform] = useState<string>(IDENTITY_AFFINE);
  const [flightTransition, setFlightTransition] = useState<string>('none');
  const [frameOpacity, setFrameOpacity] = useState<number>(1);
  const [backdropOpacity, setBackdropOpacity] = useState<number>(0);
  const [captionVisible, setCaptionVisible] = useState<boolean>(false);

  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [swapDir, setSwapDir] = useState<-1 | 0 | 1>(0);
  const [viewportEl, setViewportEl] = useState<HTMLDivElement | null>(null);

  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);
  const handoverRafRef = useRef<number | null>(null);
  const lastTapTimeRef = useRef<number>(0);
  const activeSessionRef = useRef<boolean>(false);
  const lastSessionKeyRef = useRef<number>(sessionKey);
  const renderedIdRef = useRef<string | null>(artwork?.id ?? null);
  const phaseRef = useRef<FocusStagePhase>(phase);
  const onPhaseChangeRef = useRef(onPhaseChange);
  const onRequestCloseRef = useRef(onRequestClose);
  const onRevealOriginRef = useRef(onRevealOrigin);
  const onCloseRef = useRef(onClose);
  const getOriginRef = useRef(getOriginForArtwork);
  const originRef = useRef(origin);
  const gestureRef = useRef<TouchGestureState>({
    mode: 'none',
    startX: 0,
    startY: 0,
    axis: 'none',
    pinchStartDist: 0,
    pinchStartZoom: 1,
    panStartX: 0,
    panStartY: 0,
  });

  phaseRef.current = phase;
  onPhaseChangeRef.current = onPhaseChange;
  onRequestCloseRef.current = onRequestClose;
  onRevealOriginRef.current = onRevealOrigin;
  onCloseRef.current = onClose;
  getOriginRef.current = getOriginForArtwork;
  originRef.current = origin;

  const clearScheduled = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (raf1Ref.current !== null) {
      window.cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = null;
    }
    if (raf2Ref.current !== null) {
      window.cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = null;
    }
    if (handoverRafRef.current !== null) {
      window.cancelAnimationFrame(handoverRafRef.current);
      handoverRafRef.current = null;
    }
  }, []);

  // Recompute target frame rect smoothly on viewport resize while open
  useEffect(() => {
    if (!renderedArtwork) return;
    const handleResize = () => {
      if (phaseRef.current !== 'open') return;
      const vp = getViewportSize();
      setTargetRect(
        computeTargetFrameRect(
          vp.width,
          vp.height,
          getOriginForArtwork?.(renderedArtwork.id)?.aspectRatio ?? origin?.aspectRatio ?? 4 / 3,
          vp.width < 768,
        ),
      );
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [getOriginForArtwork, origin?.aspectRatio, renderedArtwork]);

  // Body scroll lock with exact scrollbar-width compensation (zero horizontal layout shift on open/close)
  useEffect(() => {
    if (!renderedArtwork) return;
    const prevOverflow = document.body.style.overflow;
    const prevPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth =
      typeof window !== 'undefined'
        ? Math.max(0, window.innerWidth - document.documentElement.clientWidth)
        : 0;
    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.paddingRight = prevPaddingRight;
    };
  }, [renderedArtwork]);

  // Synchronize incoming `artwork` + `isOpen` + `sessionKey` into FLIP enter, step swap, or reset
  useLayoutEffect(() => {
    if (!artwork) {
      if (phaseRef.current !== 'exiting') {
        clearScheduled();
        activeSessionRef.current = false;
        renderedIdRef.current = null;
        setRenderedArtwork(null);
        setPhase('idle');
        setBackdropOpacity(0);
        setCaptionVisible(false);
        onRevealOriginRef.current?.();
        onPhaseChangeRef.current?.('idle', null);
      }
      return;
    }

    if (!effectiveOpen) {
      // Parent set isFocused=false while activeWork stays locked during exit flight -> do not re-enter
      return;
    }

    const isFreshReopen = sessionKey !== lastSessionKeyRef.current;
    lastSessionKeyRef.current = sessionKey;

    // Already open on same artwork (and not a fresh reopen) -> ignore unrelated parent re-renders
    if (
      !isFreshReopen &&
      activeSessionRef.current &&
      phaseRef.current !== 'exiting' &&
      renderedIdRef.current === artwork.id
    ) {
      return;
    }

    // Already open -> stepping to another artwork (no new entrance flight)
    if (!isFreshReopen && activeSessionRef.current && phaseRef.current !== 'exiting') {
      renderedIdRef.current = artwork.id;
      setRenderedArtwork(artwork);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setDragOffset({ x: 0, y: 0 });
      const vp = getViewportSize();
      const steppedOrigin = getOriginRef.current?.(artwork.id);
      setTargetRect(
        computeTargetFrameRect(
          vp.width,
          vp.height,
          steppedOrigin?.aspectRatio ?? 4 / 3,
          vp.width < 768,
        ),
      );
      onPhaseChangeRef.current?.('open', artwork.id);
      return;
    }

    // Fresh focus session entry (including rapid reopen mid-exit)
    clearScheduled();
    activeSessionRef.current = true;
    renderedIdRef.current = artwork.id;
    setRenderedArtwork(artwork);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDragOffset({ x: 0, y: 0 });
    setSwapDir(0);

    const vp = getViewportSize();
    const initialOrigin = originRef.current ?? getOriginRef.current?.(artwork.id) ?? null;
    const nextRect = computeTargetFrameRect(
      vp.width,
      vp.height,
      initialOrigin?.aspectRatio ?? 4 / 3,
      vp.width < 768,
    );
    setTargetRect(nextRect);

    if (enterMs === 0) {
      setPhase('open');
      setFlightTransition('none');
      setFlightTransform(IDENTITY_AFFINE);
      setFrameOpacity(1);
      setBackdropOpacity(1);
      setCaptionVisible(true);
      onPhaseChangeRef.current?.('open', artwork.id);
      return;
    }

    if (reducedMotion) {
      setPhase('entering');
      setFlightTransition('opacity 120ms linear');
      setFlightTransform(IDENTITY_AFFINE);
      setFrameOpacity(0);
      setBackdropOpacity(0);
      setCaptionVisible(false);
      onPhaseChangeRef.current?.('entering', artwork.id);

      raf1Ref.current = window.requestAnimationFrame(() => {
        setFrameOpacity(1);
        setBackdropOpacity(1);
      });
      timerRef.current = window.setTimeout(() => {
        setPhase('open');
        setCaptionVisible(true);
        onPhaseChangeRef.current?.('open', artwork.id);
      }, REDUCED_FADE_MS);
      return;
    }

    // Full Museum Dolly-In + FLIP Flight (380ms cubic-bezier(0.22, 1, 0.36, 1))
    const flip = computeFlipStartTransform(nextRect, initialOrigin);
    setPhase('entering');
    setFlightTransition('none');
    setFlightTransform(flip.start);
    setFrameOpacity(1);
    setBackdropOpacity(0);
    setCaptionVisible(false);

    // Frame 1: FLIP cover is painted over wall artwork -> hide wall artwork atomically
    raf1Ref.current = window.requestAnimationFrame(() => {
      onPhaseChangeRef.current?.('entering', artwork.id);
      // Frame 2: start GPU transform flight
      raf2Ref.current = window.requestAnimationFrame(() => {
        setFlightTransition(`transform ${enterMs}ms ${MUSEUM_EASE}`);
        setFlightTransform(flip.settled);
        setBackdropOpacity(1);
      });
    });

    timerRef.current = window.setTimeout(() => {
      setPhase('open');
      setFlightTransition('none');
      setFlightTransform(IDENTITY_AFFINE);
      setCaptionVisible(true);
      onPhaseChangeRef.current?.('open', artwork.id);
    }, enterMs);
  }, [artwork, clearScheduled, effectiveOpen, enterMs, reducedMotion, sessionKey]);

  // Clear pending timers on unmount
  useEffect(() => () => clearScheduled(), [clearScheduled]);

  // Move keyboard focus onto close control once mounted
  useEffect(() => {
    if (phase === 'open') {
      closeButtonRef.current?.focus({ preventScroll: true });
    }
  }, [phase]);

  const requestClose = useCallback(() => {
    if (!renderedArtwork || phaseRef.current === 'exiting' || phaseRef.current === 'idle') {
      return;
    }

    clearScheduled();
    setCaptionVisible(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDragOffset({ x: 0, y: 0 });

    if (exitMs === 0) {
      activeSessionRef.current = false;
      renderedIdRef.current = null;
      setPhase('idle');
      setRenderedArtwork(null);
      setBackdropOpacity(0);
      onRequestCloseRef.current?.();
      onRevealOriginRef.current?.();
      onPhaseChangeRef.current?.('idle', null);
      onCloseRef.current();
      return;
    }

    setPhase('exiting');
    onRequestCloseRef.current?.();
    onPhaseChangeRef.current?.('exiting', renderedArtwork.id);

    const finalizeWithZeroFrameHandover = () => {
      // Frame N: restore wall artwork opacity: 1 while FLIP cover still sits precisely over it
      onRevealOriginRef.current?.();
      // Frame N+1: remove FLIP cover & clear activeWork on the next animation frame
      handoverRafRef.current = window.requestAnimationFrame(() => {
        activeSessionRef.current = false;
        renderedIdRef.current = null;
        setPhase('idle');
        setRenderedArtwork(null);
        onPhaseChangeRef.current?.('idle', null);
        onCloseRef.current();
      });
    };

    if (reducedMotion) {
      setFlightTransition(`opacity ${REDUCED_FADE_MS}ms linear`);
      setFrameOpacity(0);
      setBackdropOpacity(0);
      timerRef.current = window.setTimeout(finalizeWithZeroFrameHandover, REDUCED_FADE_MS);
      return;
    }

    const vp = getViewportSize();
    const exitOrigin = getOriginRef.current?.(renderedArtwork.id) ?? originRef.current ?? null;
    const canReturnToOrigin = isOriginInViewport(exitOrigin, vp.width, vp.height);

    if (canReturnToOrigin && exitOrigin) {
      const exitFlip = computeFlipStartTransform(targetRect, exitOrigin);
      if (exitFlip.usesMatrix3d) {
        // Prime identity matrix3d so CSS Transforms L2 interpolates smoothly back into perspective quad
        setFlightTransition('none');
        setFlightTransform(IDENTITY_MATRIX_3D);
        raf1Ref.current = window.requestAnimationFrame(() => {
          setFlightTransition(`transform ${exitMs}ms ${MUSEUM_EASE}`);
          setFlightTransform(exitFlip.start);
          setBackdropOpacity(0);
        });
      } else {
        setFlightTransition(`transform ${exitMs}ms ${MUSEUM_EASE}`);
        setFlightTransform(exitFlip.start);
        setBackdropOpacity(0);
      }
    } else {
      setFlightTransition(`transform ${exitMs}ms ${MUSEUM_EASE}, opacity ${Math.round(exitMs * 0.85)}ms ease-out`);
      setFlightTransform('translate3d(0px, 18px, 0px) scale(0.92, 0.92)');
      setFrameOpacity(0);
      setBackdropOpacity(0);
    }

    timerRef.current = window.setTimeout(finalizeWithZeroFrameHandover, exitMs);
  }, [clearScheduled, exitMs, reducedMotion, renderedArtwork, targetRect]);

  const currentIndex =
    renderedArtwork && artworks && artworks.length > 1
      ? artworks.findIndex((item) => item.id === renderedArtwork.id)
      : -1;
  const canNavigate = currentIndex >= 0 && Boolean(artworks && onSelectArtwork);

  const handleStep = useCallback(
    (delta: -1 | 1) => {
      if (!canNavigate || !artworks || !onSelectArtwork || phaseRef.current === 'exiting') return;
      const nextIndex = (currentIndex + delta + artworks.length) % artworks.length;
      setSwapDir(delta);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      onSelectArtwork(artworks[nextIndex]);
    },
    [artworks, canNavigate, currentIndex, onSelectArtwork],
  );

  // Keyboard navigation: Esc closes, ArrowLeft / ArrowRight steps horizontally
  useEffect(() => {
    if (!renderedArtwork) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        requestClose();
      } else if (event.key === 'ArrowLeft' && canNavigate) {
        event.preventDefault();
        handleStep(-1);
      } else if (event.key === 'ArrowRight' && canNavigate) {
        event.preventDefault();
        handleStep(1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canNavigate, handleStep, renderedArtwork, requestClose]);

  // Non-passive mouse wheel zoom on viewing viewport
  useEffect(() => {
    if (!viewportEl) return;

    const handleNativeWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaY < 0 ? 0.25 : -0.25;
      setZoom((prev) => {
        const next = clampZoom(prev + delta);
        if (next <= 1) setPan({ x: 0, y: 0 });
        return next;
      });
    };

    viewportEl.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => {
      viewportEl.removeEventListener('wheel', handleNativeWheel);
    };
  }, [viewportEl]);

  const toggleDoubleZoom = () => {
    if (phase !== 'open') return;
    setZoom((prev) => {
      if (prev > 1.05) {
        setPan({ x: 0, y: 0 });
        return 1;
      }
      return DOUBLE_TAP_ZOOM;
    });
  };

  // Touch handlers: double-tap zoom, two-finger pinch zoom, swipe left/right to step, swipe down to close
  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (phase !== 'open') return;
    const g = gestureRef.current;

    if (event.touches.length === 2) {
      g.mode = 'pinch';
      g.pinchStartDist = touchDistance(event.touches[0], event.touches[1]);
      g.pinchStartZoom = zoom;
      return;
    }

    if (event.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapTimeRef.current < 280) {
        lastTapTimeRef.current = 0;
        toggleDoubleZoom();
        return;
      }
      lastTapTimeRef.current = now;

      const t = event.touches[0];
      g.startX = t.clientX;
      g.startY = t.clientY;
      g.axis = 'none';
      if (zoom > 1.05) {
        g.mode = 'pan';
        g.panStartX = pan.x;
        g.panStartY = pan.y;
      } else {
        g.mode = 'swipe';
      }
    }
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    if (phase !== 'open') return;
    const g = gestureRef.current;

    if (g.mode === 'pinch' && event.touches.length === 2 && g.pinchStartDist > 0) {
      const dist = touchDistance(event.touches[0], event.touches[1]);
      const next = clampZoom(g.pinchStartZoom * (dist / g.pinchStartDist));
      setZoom(next);
      if (next <= 1) setPan({ x: 0, y: 0 });
      return;
    }

    if (event.touches.length !== 1) return;
    const dx = event.touches[0].clientX - g.startX;
    const dy = event.touches[0].clientY - g.startY;

    if (g.mode === 'pan' && zoom > 1.05) {
      const maxPanX = (targetRect.width * (zoom - 1)) / 2;
      const maxPanY = (targetRect.height * (zoom - 1)) / 2;
      setPan({
        x: Math.min(maxPanX, Math.max(-maxPanX, g.panStartX + dx)),
        y: Math.min(maxPanY, Math.max(-maxPanY, g.panStartY + dy)),
      });
      return;
    }

    if (g.mode === 'swipe') {
      if (g.axis === 'none' && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
        g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      if (g.axis === 'x' && canNavigate) {
        setDragOffset({ x: dx * 0.6, y: 0 });
      } else if (g.axis === 'y' && dy > 0) {
        setDragOffset({ x: 0, y: dy });
        setBackdropOpacity(Math.max(0.25, 1 - dy / 340));
      }
    }
  };

  const handleTouchEnd = () => {
    const g = gestureRef.current;
    if (g.mode === 'swipe') {
      if (g.axis === 'x' && Math.abs(dragOffset.x) > 34 && canNavigate) {
        const dir: -1 | 1 = dragOffset.x < 0 ? 1 : -1;
        setDragOffset({ x: 0, y: 0 });
        handleStep(dir);
      } else if (g.axis === 'y' && dragOffset.y > 80) {
        requestClose();
      } else {
        setDragOffset({ x: 0, y: 0 });
        setBackdropOpacity(1);
      }
    }
    g.mode = 'none';
    g.axis = 'none';
  };

  if (!renderedArtwork || phase === 'idle') {
    return null;
  }

  const backdropDuration = phase === 'exiting' ? exitMs : enterMs;
  const dragScale =
    dragOffset.y > 0 ? Math.max(0.84, 1 - dragOffset.y / 900) : 1;
  const activeDragTransform =
    phase === 'open' && (dragOffset.x !== 0 || dragOffset.y !== 0)
      ? `translate3d(${dragOffset.x.toFixed(1)}px, ${dragOffset.y.toFixed(1)}px, 0px) scale(${dragScale.toFixed(4)})`
      : flightTransform;

  const captionStyle: React.CSSProperties = reducedMotion
    ? {
        opacity: captionVisible ? 1 : 0,
        transition: 'opacity 120ms linear',
      }
    : {
        opacity: captionVisible ? 1 : 0,
        transform: captionVisible ? 'translate3d(0, 0, 0)' : 'translate3d(0, 12px, 0)',
        transition: captionVisible
          ? `opacity 260ms ${MUSEUM_EASE} ${captionDelayMs}ms, transform 260ms ${MUSEUM_EASE} ${captionDelayMs}ms`
          : 'opacity 110ms ease-out 0ms, transform 110ms ease-out 0ms',
      };

  const swapAnimationClass =
    swapDir === 0 ? 'harbor-lightbox-frame' : 'harbor-lightbox-frame';
  const sideArrowsFit = targetRect.left >= 56;

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`作品赏析：${renderedArtwork.title}`}
      data-focus-lightbox="true"
      data-focus-phase={phase}
      className="neutral-surface fixed inset-0 z-50 select-none text-pure-mat"
    >
      {/* Pure opacity backdrop (zero backdrop-blur GPU teardown; desktop dimmer lives permanently in ArtApp) */}
      <div
        aria-hidden="true"
        data-focus-backdrop="true"
        data-focus-fade="true"
        onClick={requestClose}
        style={{
          opacity: externalDimmer ? 1 : backdropOpacity,
          transition:
            externalDimmer || dragOffset.y > 0
              ? 'none'
              : `opacity ${backdropDuration}ms ${reducedMotion ? 'linear' : MUSEUM_EASE}`,
        }}
        className={externalDimmer ? 'fixed inset-0 bg-transparent' : 'fixed inset-0 bg-lightbox-bg'}
      />

      {/* Minimalist top gallery controls (hidden immediately on exit, zero blue, 0px corners) */}
      <div
        data-focus-fade="true"
        style={{
          opacity: captionVisible ? 1 : 0,
          transition: captionVisible
            ? `opacity 220ms ${MUSEUM_EASE}`
            : 'opacity 100ms ease-out',
        }}
        className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-2 px-4 py-3 sm:px-6 sm:py-4"
      >
        <span className="pointer-events-auto min-w-0 truncate whitespace-nowrap font-mono text-xs tracking-[0.06em] text-neutral-300">
          {canNavigate && artworks
            ? `${String(currentIndex + 1).padStart(2, '0')} / ${String(artworks.length).padStart(2, '0')} · `
            : ''}
          {renderedArtwork.year}
          <span className="hidden sm:inline"> · {renderedArtwork.category}</span>
        </span>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            aria-label="缩小"
            onClick={() =>
              setZoom((z) => {
                const next = clampZoom(z - ZOOM_STEP);
                if (next <= 1) setPan({ x: 0, y: 0 });
                return next;
              })
            }
            disabled={zoom <= MIN_ZOOM}
            className="rounded-none border border-pure-mat/25 bg-ink-black/85 p-2 text-pure-mat transition-opacity duration-150 hover:border-pure-mat disabled:opacity-40"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span
            data-zoom-level={String(zoom)}
            className="min-w-[46px] text-center font-mono text-xs text-neutral-300"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="放大"
            onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
            disabled={zoom >= MAX_ZOOM}
            className="rounded-none border border-pure-mat/25 bg-ink-black/85 p-2 text-pure-mat transition-opacity duration-150 hover:border-pure-mat disabled:opacity-40"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          {zoom > 1 && (
            <button
              type="button"
              aria-label="重置缩放"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="rounded-none border border-pure-mat/25 bg-ink-black/85 p-2 text-pure-mat transition-opacity duration-150 hover:border-pure-mat"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="关闭"
            onClick={requestClose}
            className="ml-1 rounded-none border border-pure-mat/45 bg-ink-black/85 p-2 text-pure-mat transition-colors duration-150 hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* FLIP Shared-Element 0-deg Pure #FFFFFF Archival Matboard Frame */}
      <div
        ref={setViewportEl}
        data-lightbox-viewport="true"
        data-focus-stage-frame="true"
        data-focus-fade="true"
        onDoubleClick={toggleDoubleZoom}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          position: 'fixed',
          left: `${targetRect.left.toFixed(2)}px`,
          top: `${targetRect.top.toFixed(2)}px`,
          width: `${targetRect.width.toFixed(2)}px`,
          height: `${targetRect.height.toFixed(2)}px`,
          transformOrigin: '0 0',
          transform: activeDragTransform,
          opacity: frameOpacity,
          transition: dragOffset.x !== 0 || dragOffset.y !== 0 ? 'none' : flightTransition,
          willChange: 'transform, opacity',
        }}
        className="z-20 overflow-hidden rounded-none bg-pure-mat p-3 sm:p-5"
      >
        <div
          key={renderedArtwork.id}
          data-lightbox-artwork-id={renderedArtwork.id}
          className={`${swapAnimationClass} flex h-full w-full items-center justify-center overflow-hidden bg-pure-mat`}
        >
          <img
            src={renderedArtwork.coverUrl}
            alt={renderedArtwork.title}
            draggable={false}
            style={{
              transform: `translate3d(${pan.x.toFixed(1)}px, ${pan.y.toFixed(1)}px, 0px) scale(${zoom})`,
              transformOrigin: 'center center',
              transition:
                gestureRef.current.mode === 'pan' || gestureRef.current.mode === 'pinch'
                  ? 'none'
                  : reducedMotion
                    ? 'none'
                    : `transform 220ms ${MUSEUM_EASE}`,
            }}
            className="block h-full w-full object-contain"
          />
        </div>
      </div>

      {/* Horizontal Step Navigation Buttons (floating in outer margin when space allows) */}
      {canNavigate && sideArrowsFit && (
        <div
          data-focus-fade="true"
          style={{
            opacity: captionVisible ? 1 : 0,
            transition: captionVisible ? `opacity 200ms ${MUSEUM_EASE}` : 'opacity 100ms ease-out',
          }}
        >
          <button
            type="button"
            aria-label="上一件作品"
            onClick={() => handleStep(-1)}
            className="fixed top-1/2 left-6 z-30 -translate-y-1/2 rounded-none border border-pure-mat/30 bg-ink-black/80 p-2.5 text-pure-mat transition-colors duration-150 hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="下一件作品"
            onClick={() => handleStep(1)}
            className="fixed top-1/2 right-6 z-30 -translate-y-1/2 rounded-none border border-pure-mat/30 bg-ink-black/80 p-2.5 text-pure-mat transition-colors duration-150 hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Museum Wall Caption Plaque — enters 80ms after frame settles, exits first */}
      <footer
        data-focus-caption="true"
        data-focus-fade="true"
        style={{
          ...captionStyle,
          paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))',
        }}
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pt-3 sm:px-8"
      >
        <div className="pointer-events-auto mx-auto flex max-w-3xl flex-col gap-2 border-t border-pure-mat/15 pt-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-3">
              <h2 className="truncate font-sans text-base font-semibold tracking-[0.01em] text-pure-mat sm:text-lg">
                {renderedArtwork.title}
              </h2>
              {canNavigate && !sideArrowsFit && (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label="上一件作品"
                    onClick={() => handleStep(-1)}
                    className="rounded-none border border-pure-mat/30 bg-ink-black/85 p-1.5 text-pure-mat"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="下一件作品"
                    onClick={() => handleStep(1)}
                    className="rounded-none border border-pure-mat/30 bg-ink-black/85 p-1.5 text-pure-mat"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
            {renderedArtwork.description && (
              <p className="line-clamp-2 max-w-[60ch] text-xs leading-relaxed text-neutral-300 sm:text-sm">
                {renderedArtwork.description}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <span className="rounded-none border border-pure-mat/20 bg-ink-black/80 px-2 py-0.5 font-mono text-[11px] text-neutral-300 sm:hidden">
              {renderedArtwork.category}
            </span>
            {renderedArtwork.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-none border border-pure-mat/20 bg-ink-black/80 px-2 py-0.5 font-mono text-[11px] text-neutral-300"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}
