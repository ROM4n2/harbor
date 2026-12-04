import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { computeTargetFrameRect, type FocusRect } from '@/features/artworks/focusOrigin';
import { usePrefersReducedMotion } from '@/shared/stage/ViewportStage';
import type { ArtworkItem } from '@/shared/types/content';

export type FocusStagePhase = 'idle' | 'entering' | 'open' | 'exiting';

export interface ArtworkLightboxProps {
  artwork: ArtworkItem | null;
  /** Explicit open boolean decoupled from `artwork` so parent keeps `activeWork` & `cameraOrigin` locked through exit. */
  isOpen?: boolean;
  /** Monotonic counter incremented on each fresh open so rapid reopen mid-exit starts cleanly. */
  sessionKey?: number;
  artworks?: readonly ArtworkItem[];
  /** Optional natural width/height aspect ratio of the clicked artwork for immediate framing. */
  aspectRatio?: number;
  /** Optional lookup for natural aspect ratios when stepping horizontally across artworks. */
  getAspectRatio?: (artworkId: string) => number | undefined;
  onSelectArtwork?: (artwork: ArtworkItem) => void;
  /** Fired immediately when user requests close (parent flips `isFocused = false`, keeps `activeWork` locked). */
  onRequestClose?: () => void;
  onClose: () => void;
  /** When true, parent renders the permanent `#121212` GPU opacity dimmer so lightbox backdrop is transparent click-only. */
  externalDimmer?: boolean;
  /** Optional animation duration override (e.g. 0 for synchronous unit tests). */
  transitionMs?: number;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.5;
const DOUBLE_TAP_ZOOM = 2.25;

// Decoupled cinema motion timings:
// Open (340ms): stage dollies 1 -> 1.24 & #121212 dimmer fades 0 -> 0.88;
//               0-deg preview reveals after 60ms (280ms -> settles at 340ms);
//               bottom caption reveals after another 60ms (120ms delay, 220ms -> settles at 340ms).
// Close (260ms): preview & caption fade out scale(1 -> 0.96) + opacity(1 -> 0) in 200ms;
//                dimmer fades 0.88 -> 0 & stage dollies 1.24 -> 1 over 260ms before unmount.
const ENTER_DURATION_MS = 340;
const FRAME_ENTER_DELAY_MS = 60;
const FRAME_ENTER_DURATION_MS = 280;
const CAPTION_ENTER_DELAY_MS = 120;
const CAPTION_ENTER_DURATION_MS = 220;
const EXIT_DURATION_MS = 260;
const EXIT_FADE_MS = 200;
const REDUCED_FADE_MS = 120;
const DIMMER_TARGET_OPACITY = 0.88;
const MUSEUM_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

const FRAME_ENTER_START_TRANSFORM = 'scale(0.95) translateZ(0)';
const FRAME_SETTLED_TRANSFORM = 'scale(1) translateZ(0)';
const FRAME_EXIT_TRANSFORM = 'scale(0.96) translateZ(0)';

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
  aspectRatio,
  getAspectRatio,
  onSelectArtwork,
  onRequestClose,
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

  const [renderedArtwork, setRenderedArtwork] = useState<ArtworkItem | null>(artwork);
  const [phase, setPhase] = useState<FocusStagePhase>(artwork ? 'entering' : 'idle');
  const [targetRect, setTargetRect] = useState<FocusRect>(() => {
    const vp = getViewportSize();
    return computeTargetFrameRect(vp.width, vp.height, aspectRatio ?? 4 / 3, vp.width < 768);
  });
  const [frameTransform, setFrameTransform] = useState<string>(FRAME_SETTLED_TRANSFORM);
  const [frameTransition, setFrameTransition] = useState<string>('none');
  const [frameOpacity, setFrameOpacity] = useState<number>(0);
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
  const lastTapTimeRef = useRef<number>(0);
  const activeSessionRef = useRef<boolean>(false);
  const lastSessionKeyRef = useRef<number>(sessionKey);
  const renderedIdRef = useRef<string | null>(artwork?.id ?? null);
  const phaseRef = useRef<FocusStagePhase>(phase);
  const activeRatioRef = useRef<number>(aspectRatio ?? 4 / 3);
  const onRequestCloseRef = useRef(onRequestClose);
  const onCloseRef = useRef(onClose);
  const getAspectRatioRef = useRef(getAspectRatio);
  const aspectRatioRef = useRef(aspectRatio);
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
  onRequestCloseRef.current = onRequestClose;
  onCloseRef.current = onClose;
  getAspectRatioRef.current = getAspectRatio;
  aspectRatioRef.current = aspectRatio;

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
  }, []);

  // Recompute centered target frame rect smoothly on viewport resize while open
  useEffect(() => {
    if (!renderedArtwork) return;
    const handleResize = () => {
      if (phaseRef.current !== 'open') return;
      const vp = getViewportSize();
      setTargetRect(
        computeTargetFrameRect(vp.width, vp.height, activeRatioRef.current, vp.width < 768),
      );
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [renderedArtwork]);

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

  // Synchronize incoming `artwork` + `isOpen` + `sessionKey` into quiet centered reveal, step swap, or reset
  useLayoutEffect(() => {
    if (!artwork) {
      if (phaseRef.current !== 'exiting') {
        clearScheduled();
        activeSessionRef.current = false;
        renderedIdRef.current = null;
        setRenderedArtwork(null);
        setPhase('idle');
        setFrameOpacity(0);
        setBackdropOpacity(0);
        setCaptionVisible(false);
      }
      return;
    }

    if (!effectiveOpen) {
      // Parent flipped isFocused=false while activeWork stays locked during 260ms exit -> do not re-enter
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

    // Already open -> stepping horizontally to another artwork (no new entrance animation)
    if (!isFreshReopen && activeSessionRef.current && phaseRef.current !== 'exiting') {
      renderedIdRef.current = artwork.id;
      setRenderedArtwork(artwork);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setDragOffset({ x: 0, y: 0 });
      const vp = getViewportSize();
      const steppedRatio = getAspectRatioRef.current?.(artwork.id) ?? 4 / 3;
      activeRatioRef.current = steppedRatio;
      setTargetRect(computeTargetFrameRect(vp.width, vp.height, steppedRatio, vp.width < 768));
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
    const initialRatio = aspectRatioRef.current ?? getAspectRatioRef.current?.(artwork.id) ?? 4 / 3;
    activeRatioRef.current = initialRatio;
    const nextRect = computeTargetFrameRect(vp.width, vp.height, initialRatio, vp.width < 768);
    setTargetRect(nextRect);

    if (enterMs === 0) {
      setPhase('open');
      setFrameTransition('none');
      setFrameTransform(FRAME_SETTLED_TRANSFORM);
      setFrameOpacity(1);
      setBackdropOpacity(DIMMER_TARGET_OPACITY);
      setCaptionVisible(true);
      return;
    }

    if (reducedMotion) {
      setPhase('entering');
      setFrameTransition(`opacity ${REDUCED_FADE_MS}ms linear`);
      setFrameTransform(FRAME_SETTLED_TRANSFORM);
      setFrameOpacity(0);
      setBackdropOpacity(0);
      setCaptionVisible(false);

      raf1Ref.current = window.requestAnimationFrame(() => {
        setFrameOpacity(1);
        setBackdropOpacity(DIMMER_TARGET_OPACITY);
        setCaptionVisible(true);
      });
      timerRef.current = window.setTimeout(() => {
        setPhase('open');
      }, REDUCED_FADE_MS);
      return;
    }

    // Decoupled Cinema Reveal (340ms):
    // Centered preview starts at scale(0.95) + opacity: 0, waits 60ms, reveals to scale(1) + opacity: 1 (280ms);
    // Caption reveals after an extra 60ms (120ms total delay, 220ms -> settles cleanly at 340ms).
    setPhase('entering');
    setFrameTransition('none');
    setFrameTransform(FRAME_ENTER_START_TRANSFORM);
    setFrameOpacity(0);
    setBackdropOpacity(0);
    setCaptionVisible(false);

    // Commit initial hidden scale(0.95) state before starting the GPU reveal transition
    raf1Ref.current = window.requestAnimationFrame(() => {
      raf2Ref.current = window.requestAnimationFrame(() => {
        setFrameTransition(
          `transform ${FRAME_ENTER_DURATION_MS}ms ${MUSEUM_EASE} ${FRAME_ENTER_DELAY_MS}ms, opacity ${FRAME_ENTER_DURATION_MS}ms ${MUSEUM_EASE} ${FRAME_ENTER_DELAY_MS}ms`,
        );
        setFrameTransform(FRAME_SETTLED_TRANSFORM);
        setFrameOpacity(1);
        setBackdropOpacity(DIMMER_TARGET_OPACITY);
        setCaptionVisible(true);
      });
    });

    timerRef.current = window.setTimeout(() => {
      setPhase('open');
    }, enterMs);
  }, [artwork, clearScheduled, effectiveOpen, enterMs, reducedMotion, sessionKey]);

  // Clear pending timers on unmount
  useEffect(() => () => clearScheduled(), [clearScheduled]);

  // Move keyboard focus onto close control once open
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
      setFrameOpacity(0);
      setBackdropOpacity(0);
      onRequestCloseRef.current?.();
      onCloseRef.current();
      return;
    }

    setPhase('exiting');
    onRequestCloseRef.current?.();
    setBackdropOpacity(0);

    const finalizeClose = () => {
      activeSessionRef.current = false;
      renderedIdRef.current = null;
      setPhase('idle');
      setRenderedArtwork(null);
      onCloseRef.current();
    };

    if (reducedMotion) {
      setFrameTransition(`opacity ${REDUCED_FADE_MS}ms linear`);
      setFrameOpacity(0);
      timerRef.current = window.setTimeout(finalizeClose, REDUCED_FADE_MS);
      return;
    }

    // Decoupled Cinema Close (260ms total):
    // Centered preview & caption fade out scale(1 -> 0.96) + opacity(1 -> 0) in 200ms while
    // backdrop (0.88 -> 0) and stage dolly (1.24 -> 1) finish settling at 260ms.
    setFrameTransition(
      `transform ${EXIT_FADE_MS}ms ${MUSEUM_EASE}, opacity ${EXIT_FADE_MS}ms ${MUSEUM_EASE}`,
    );
    setFrameTransform(FRAME_EXIT_TRANSFORM);
    setFrameOpacity(0);

    timerRef.current = window.setTimeout(finalizeClose, exitMs);
  }, [clearScheduled, exitMs, reducedMotion, renderedArtwork]);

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
        setBackdropOpacity(DIMMER_TARGET_OPACITY * Math.max(0.25, 1 - dy / 340));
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
        setBackdropOpacity(DIMMER_TARGET_OPACITY);
      }
    }
    g.mode = 'none';
    g.axis = 'none';
  };

  const handleImageLoad = (event: React.SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      const naturalRatio = img.naturalWidth / img.naturalHeight;
      if (Math.abs(naturalRatio - activeRatioRef.current) > 0.02) {
        activeRatioRef.current = naturalRatio;
        const vp = getViewportSize();
        setTargetRect(computeTargetFrameRect(vp.width, vp.height, naturalRatio, vp.width < 768));
      }
    }
  };

  if (!renderedArtwork || phase === 'idle') {
    return null;
  }

  const backdropDuration = phase === 'exiting' ? exitMs : enterMs;
  const dragScale = dragOffset.y > 0 ? Math.max(0.84, 1 - dragOffset.y / 900) : 1;
  const activeFrameTransform =
    phase === 'open' && (dragOffset.x !== 0 || dragOffset.y !== 0)
      ? `translate3d(${dragOffset.x.toFixed(1)}px, ${dragOffset.y.toFixed(1)}px, 0px) scale(${dragScale.toFixed(4)})`
      : frameTransform;

  const captionStyle: React.CSSProperties = reducedMotion
    ? {
        opacity: captionVisible ? 1 : 0,
        transition: `opacity ${REDUCED_FADE_MS}ms linear`,
      }
    : captionVisible
      ? {
          opacity: 1,
          transform: FRAME_SETTLED_TRANSFORM,
          transition: `opacity ${CAPTION_ENTER_DURATION_MS}ms ${MUSEUM_EASE} ${CAPTION_ENTER_DELAY_MS}ms, transform ${CAPTION_ENTER_DURATION_MS}ms ${MUSEUM_EASE} ${CAPTION_ENTER_DELAY_MS}ms`,
        }
      : phase === 'exiting'
        ? {
            opacity: 0,
            transform: FRAME_EXIT_TRANSFORM,
            transition: `opacity ${EXIT_FADE_MS}ms ${MUSEUM_EASE} 0ms, transform ${EXIT_FADE_MS}ms ${MUSEUM_EASE} 0ms`,
          }
        : {
            opacity: 0,
            transform: 'translate3d(0px, 8px, 0px)',
            transition: 'none',
          };

  const chromeOpacityStyle: React.CSSProperties = reducedMotion
    ? {
        opacity: captionVisible ? 1 : 0,
        transition: `opacity ${REDUCED_FADE_MS}ms linear`,
      }
    : captionVisible
      ? {
          opacity: 1,
          transition: `opacity ${CAPTION_ENTER_DURATION_MS}ms ${MUSEUM_EASE} ${CAPTION_ENTER_DELAY_MS}ms`,
        }
      : phase === 'exiting'
        ? {
            opacity: 0,
            transition: `opacity ${EXIT_FADE_MS}ms ${MUSEUM_EASE} 0ms`,
          }
        : {
            opacity: 0,
            transition: 'none',
          };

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
      {/* Pure opacity #121212 dimmer (desktop dimmer lives permanently in ArtApp; zero backdrop-blur) */}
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

      {/* Minimalist top gallery controls */}
      <div
        data-focus-fade="true"
        style={chromeOpacityStyle}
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

      {/* Decoupled Centered 0-deg Pure #FFFFFF Archival Matboard Frame (no FLIP handover) */}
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
          transformOrigin: 'center center',
          transform: activeFrameTransform,
          opacity: frameOpacity,
          transition: dragOffset.x !== 0 || dragOffset.y !== 0 ? 'none' : frameTransition,
          willChange: 'transform, opacity',
        }}
        className="z-20 overflow-hidden rounded-none bg-pure-mat p-3 sm:p-5"
      >
        <div
          key={renderedArtwork.id}
          data-lightbox-artwork-id={renderedArtwork.id}
          style={swapDir === 0 ? { animation: 'none' } : undefined}
          className="harbor-lightbox-frame flex h-full w-full items-center justify-center overflow-hidden bg-pure-mat"
        >
          <img
            src={renderedArtwork.coverUrl}
            alt={renderedArtwork.title}
            draggable={false}
            onLoad={handleImageLoad}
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
        <div data-focus-fade="true" style={chromeOpacityStyle}>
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

      {/* Museum Wall Caption Plaque — enters 60ms after preview (120ms total), exits scale(1->0.96) + opacity(0) in 200ms */}
      <footer
        data-focus-caption="true"
        data-focus-fade="true"
        style={{
          ...captionStyle,
          transformOrigin: 'center center',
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
