import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { Link, useInRouterContext, useNavigate } from 'react-router';
import { cn } from '@/shared/lib/utils';
import { usePrefersReducedMotion } from '@/shared/stage/ViewportStage';

export type TransitionSurface = 'apex' | 'art' | 'space';
export type TransitionTarget = 'home' | 'cv' | 'art' | 'space';
export type TransitionPhase = 'entering' | 'idle' | 'exiting';

interface CurtainSpec {
  bgClass: string;
  barClass: string;
  code: string;
  label: string;
}

const CURTAIN_SPECS: Record<TransitionTarget, CurtainSpec> = {
  home: {
    bgClass: 'bg-glassy-sapphire',
    barClass: 'bg-cobalt-run',
    code: '31°N · HARBOR TERMINAL',
    label: 'APEX PORTAL',
  },
  cv: {
    bgClass: 'bg-glassy-sapphire',
    barClass: 'bg-cobalt-run',
    code: 'BERTH 01 · TOWER DECK',
    label: '工程与架构 /CV',
  },
  art: {
    bgClass: 'bg-gallery-void',
    barClass: 'bg-pure-mat',
    code: 'BERTH 02 · CONCRETE GALLERY',
    label: '视觉作品集 ART.',
  },
  space: {
    bgClass: 'bg-concrete-base',
    barClass: 'bg-pure-mat',
    code: 'HARBOR SPACE · 90° DESK',
    label: '两人共创工作台',
  },
};

function defaultTargetForSurface(surface: TransitionSurface): TransitionTarget {
  if (surface === 'art') return 'art';
  if (surface === 'space') return 'space';
  if (typeof window !== 'undefined') {
    const pathname = window.location.pathname;
    if (pathname === '/cv' || pathname.startsWith('/cv/')) {
      return 'cv';
    }
  }
  return 'home';
}

interface TransitionContextValue {
  inProvider: boolean;
  phase: TransitionPhase;
  destination: TransitionTarget;
  lensOrigin: string;
  lensDiveStyle: CSSProperties;
  startInternalTransition: (to: string, target: TransitionTarget, lensOrigin?: string) => void;
  startExternalTransition: (href: string, target: TransitionTarget, lensOrigin?: string) => void;
}

const noop = () => {};

const TransitionContext = createContext<TransitionContextValue>({
  inProvider: false,
  phase: 'idle',
  destination: 'home',
  lensOrigin: '50% 50%',
  lensDiveStyle: {},
  startInternalTransition: noop,
  startExternalTransition: noop,
});

export function useHarborTransition(): TransitionContextValue {
  return useContext(TransitionContext);
}

function RouterNavigateConnector({
  navigateRef,
}: {
  navigateRef: React.MutableRefObject<((to: string) => void) | null>;
}) {
  const navigate = useNavigate();
  useEffect(() => {
    navigateRef.current = (to: string) => {
      void navigate(to);
    };
    return () => {
      navigateRef.current = null;
    };
  }, [navigate, navigateRef]);
  return null;
}

interface TransitionProviderProps {
  surface: TransitionSurface;
  exitDurationMs?: number;
  enterDurationMs?: number;
  onNavigateExternal?: (href: string) => void;
  children: ReactNode;
}

export function TransitionProvider({
  surface,
  exitDurationMs = 460,
  enterDurationMs = 560,
  onNavigateExternal,
  children,
}: TransitionProviderProps) {
  const inRouter = useInRouterContext();
  const reducedMotion = usePrefersReducedMotion();
  const navigateRef = useRef<((to: string) => void) | null>(null);
  const timerRef = useRef<number | null>(null);
  const enterTimerRef = useRef<number | null>(null);
  const exitingRef = useRef(false);

  const initialTarget = defaultTargetForSurface(surface);
  const [phase, setPhase] = useState<TransitionPhase>(() => (reducedMotion ? 'idle' : 'entering'));
  const [destination, setDestination] = useState<TransitionTarget>(initialTarget);
  const [lensOrigin, setLensOrigin] = useState<string>('50% 50%');

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current);
      enterTimerRef.current = null;
    }
    exitingRef.current = false;
  }, []);

  // Arrival curtain auto-retraction
  useEffect(() => {
    if (reducedMotion) {
      setPhase('idle');
      return;
    }
    enterTimerRef.current = window.setTimeout(() => {
      setPhase('idle');
      enterTimerRef.current = null;
    }, enterDurationMs);

    return () => {
      clearTimers();
    };
  }, [clearTimers, enterDurationMs, reducedMotion]);

  // Reset stuck curtain cleanly when returning via browser bfcache Back/Forward
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        clearTimers();
        setPhase('idle');
      }
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [clearTimers]);

  const navigateExternal = useCallback(
    (href: string) => {
      if (onNavigateExternal) {
        onNavigateExternal(href);
        return;
      }
      window.location.assign(href);
    },
    [onNavigateExternal],
  );

  const startInternalTransition = useCallback(
    (to: string, target: TransitionTarget, origin = '50% 45%') => {
      const doNav = () => {
        if (navigateRef.current) {
          navigateRef.current(to);
        } else {
          navigateExternal(to);
        }
      };

      if (reducedMotion || exitDurationMs <= 0) {
        clearTimers();
        setPhase('idle');
        doNav();
        return;
      }

      if (exitingRef.current || phase === 'exiting') return;
      clearTimers();
      exitingRef.current = true;
      setDestination(target);
      setLensOrigin(origin);
      setPhase('exiting');

      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        exitingRef.current = false;
        doNav();
        setPhase('entering');
        enterTimerRef.current = window.setTimeout(() => {
          enterTimerRef.current = null;
          setPhase('idle');
        }, enterDurationMs);
      }, exitDurationMs);
    },
    [clearTimers, enterDurationMs, exitDurationMs, navigateExternal, phase, reducedMotion],
  );

  const startExternalTransition = useCallback(
    (href: string, target: TransitionTarget, origin = '50% 50%') => {
      if (reducedMotion || exitDurationMs <= 0) {
        clearTimers();
        setPhase('idle');
        navigateExternal(href);
        return;
      }

      if (exitingRef.current || phase === 'exiting') return;
      clearTimers();
      exitingRef.current = true;
      setDestination(target);
      setLensOrigin(origin);
      setPhase('exiting');

      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        exitingRef.current = false;
        navigateExternal(href);
      }, exitDurationMs);
    },
    [clearTimers, exitDurationMs, navigateExternal, phase, reducedMotion],
  );

  const lensDiveStyle = useMemo<CSSProperties>(() => {
    if (reducedMotion || phase !== 'exiting') {
      return {};
    }
    return {
      transform: 'scale(1.065)',
      transformOrigin: lensOrigin,
      filter: 'brightness(0.76)',
      transition: `transform ${exitDurationMs}ms var(--ease-cinema), filter ${exitDurationMs}ms var(--ease-cinema)`,
    };
  }, [exitDurationMs, lensOrigin, phase, reducedMotion]);

  const value = useMemo<TransitionContextValue>(
    () => ({
      inProvider: true,
      phase,
      destination,
      lensOrigin,
      lensDiveStyle,
      startInternalTransition,
      startExternalTransition,
    }),
    [destination, lensDiveStyle, lensOrigin, phase, startExternalTransition, startInternalTransition],
  );

  const spec = CURTAIN_SPECS[destination];

  return (
    <TransitionContext.Provider value={value}>
      {inRouter && <RouterNavigateConnector navigateRef={navigateRef} />}
      {children}

      {phase !== 'idle' && (
        <div
          aria-hidden="true"
          data-transition-curtain="true"
          data-phase={phase}
          data-destination={destination}
          className={cn(
            'fixed inset-0 z-[100] flex flex-col items-center justify-center rounded-none px-6 text-pure-mat',
            spec.bgClass,
            phase === 'exiting'
              ? 'pointer-events-auto harbor-curtain-exiting'
              : 'pointer-events-none harbor-curtain-entering',
          )}
        >
          <div className="w-full max-w-sm space-y-3 text-center select-none">
            <p className="font-mono text-xs font-medium tracking-[0.16em] text-pure-mat/80 uppercase">
              {spec.code}
            </p>
            <p className="font-display text-2xl font-bold tracking-[0.06em] text-pure-mat sm:text-3xl">
              {spec.label}
            </p>
            <div className="mx-auto h-px w-full overflow-hidden bg-pure-mat/20">
              <div
                className={cn(
                  'h-full w-full',
                  spec.barClass,
                  phase === 'exiting' && 'harbor-curtain-progress',
                )}
              />
            </div>
          </div>
        </div>
      )}
    </TransitionContext.Provider>
  );
}

interface TransitionLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to?: string;
  href?: string;
  targetSurface: TransitionTarget;
  lensOrigin?: string;
}

function isModifiedClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

export function TransitionLink({
  to,
  href,
  targetSurface,
  lensOrigin,
  onClick,
  target,
  children,
  ...rest
}: TransitionLinkProps) {
  const { inProvider, startInternalTransition, startExternalTransition } = useHarborTransition();

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (!inProvider || event.defaultPrevented || isModifiedClick(event) || target === '_blank') {
      return;
    }
    event.preventDefault();
    if (to) {
      startInternalTransition(to, targetSurface, lensOrigin);
    } else if (href) {
      startExternalTransition(href, targetSurface, lensOrigin);
    }
  };

  if (to) {
    return (
      <Link to={to} target={target} onClick={handleClick} {...rest}>
        {children}
      </Link>
    );
  }

  return (
    <a href={href} target={target} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}
