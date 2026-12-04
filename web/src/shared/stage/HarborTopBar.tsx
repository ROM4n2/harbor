import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { TransitionLink } from '@/shared/stage/TransitionContext';
import { HARBOR_URLS } from '@/shared/stage/geometry';

export type HarborRouteKey = 'home' | 'cv' | 'art' | 'space';

function formatLocalTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function LiveTelemetryClock({ neutral }: { neutral: boolean }) {
  const [timeText, setTimeText] = useState<string>(() => formatLocalTime(new Date()));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTimeText(formatLocalTime(new Date()));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <span
      data-live-clock="true"
      className="hidden shrink-0 items-center gap-1.5 font-mono text-[11px] font-medium tracking-[0.08em] text-pure-mat/80 lg:inline-flex"
    >
      <span
        aria-hidden="true"
        className={cn(
          'harbor-beacon inline-block h-1.5 w-1.5 rounded-none',
          neutral ? 'bg-pure-mat' : 'bg-cobalt-run ring-1 ring-pure-mat/80',
        )}
      />
      <span>{timeText}</span>
    </span>
  );
}

interface HarborTopBarProps {
  coordinate?: string;
  activeRoute: HarborRouteKey;
  tone?: 'cobalt' | 'neutral';
  /** Defaults to false: only Apex `/` and `space.` explicitly opt into rendering SPACE. */
  showSpaceLink?: boolean;
  /** True inside Apex React Router (`/` and `/cv`); false on `art.` and `space.` subdomains. */
  useApexRouter?: boolean;
  activeBerthHighlight?: 'cv' | 'art' | null;
  onBerthFocus?: (berth: 'cv' | 'art' | null) => void;
  rightExtra?: ReactNode;
  className?: string;
}

export function HarborTopBar({
  coordinate,
  activeRoute,
  tone = 'cobalt',
  showSpaceLink = false,
  useApexRouter = false,
  activeBerthHighlight = null,
  onBerthFocus,
  rightExtra,
  className,
}: HarborTopBarProps) {
  const isNeutral = tone === 'neutral';

  const brandClasses =
    'shrink-0 font-display text-[22px] font-bold uppercase leading-none tracking-[-0.03em] text-pure-mat transition-opacity duration-150 hover:opacity-90 sm:text-[30px]';

  const cvHighlighted = activeRoute === 'cv' || activeBerthHighlight === 'cv';
  const artHighlighted = activeRoute === 'art' || activeBerthHighlight === 'art';
  const spaceHighlighted = activeRoute === 'space';

  const cvTileClass = cn(
    'inline-flex items-baseline gap-1 rounded-none border px-2.5 py-1.5 font-display text-sm font-bold uppercase tracking-[0.04em] transition-colors duration-150 ease-[var(--ease-kiln)] sm:px-3.5 sm:py-2 sm:text-base',
    isNeutral
      ? cvHighlighted
        ? 'border-pure-mat bg-pure-mat text-ink-black'
        : 'border-pure-mat/35 bg-ink-black/85 text-pure-mat hover:border-pure-mat hover:bg-ink-black'
      : cvHighlighted
        ? 'border-cobalt-run bg-cobalt-run text-pure-mat'
        : 'border-pure-mat/25 bg-ink-black/85 text-pure-mat hover:border-cobalt-run hover:bg-cobalt-run',
  );

  const artTileClass = cn(
    'inline-flex items-baseline gap-1 rounded-none border px-2.5 py-1.5 font-display text-sm font-bold uppercase tracking-[0.04em] transition-colors duration-150 ease-[var(--ease-kiln)] sm:px-3.5 sm:py-2 sm:text-base',
    isNeutral
      ? artHighlighted
        ? 'border-pure-mat bg-pure-mat text-ink-black'
        : 'border-pure-mat/35 bg-ink-black/85 text-pure-mat hover:border-pure-mat hover:bg-ink-black'
      : artHighlighted
        ? 'border-pure-mat bg-pure-mat text-ink-black'
        : 'border-pure-mat/25 bg-ink-black/85 text-pure-mat hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black',
  );

  const spaceTileClass = cn(
    'inline-flex items-center rounded-none border px-2.5 py-1.5 font-display text-xs font-bold uppercase tracking-[0.05em] transition-colors duration-150 ease-[var(--ease-kiln)] sm:px-3.5 sm:py-2 sm:text-sm',
    spaceHighlighted
      ? 'border-pure-mat bg-pure-mat text-ink-black'
      : 'border-pure-mat/40 bg-pure-mat/12 text-pure-mat/80 hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black',
  );

  return (
    <header
      className={cn(
        'pointer-events-auto relative z-30 w-full rounded-none px-4 pt-3.5 pb-2.5 sm:px-6 sm:pt-4',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3 sm:gap-5">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-5">
          {useApexRouter ? (
            <TransitionLink
              to="/"
              targetSurface="home"
              className={brandClasses}
              aria-label="HARBOR 首页"
            >
              HARBOR
            </TransitionLink>
          ) : (
            <TransitionLink
              href={HARBOR_URLS.apex}
              targetSurface="home"
              className={brandClasses}
              aria-label="HARBOR 首页"
            >
              HARBOR
            </TransitionLink>
          )}

          {coordinate ? (
            <div className="hidden min-w-0 flex-1 items-center gap-3 md:flex">
              <span className="shrink-0 font-mono text-xs font-medium tracking-[0.08em] text-pure-mat/90">
                {coordinate}
              </span>
              <span aria-hidden="true" className="h-px flex-1 bg-pure-mat/45" />
              <LiveTelemetryClock neutral={isNeutral} />
            </div>
          ) : (
            <div className="hidden items-center md:flex">
              <LiveTelemetryClock neutral={isNeutral} />
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {rightExtra}

          <nav aria-label="主域导航" className="flex shrink-0 items-center gap-1.5">
            {useApexRouter ? (
              <TransitionLink
                to="/cv"
                targetSurface="cv"
                lensOrigin="52% 33%"
                aria-current={activeRoute === 'cv' ? 'page' : undefined}
                onMouseEnter={() => onBerthFocus?.('cv')}
                onMouseLeave={() => onBerthFocus?.(null)}
                onFocus={() => onBerthFocus?.('cv')}
                onBlur={() => onBerthFocus?.(null)}
                className={cvTileClass}
              >
                <span className="font-mono text-[10px] opacity-80">01</span>
                <span>CV</span>
              </TransitionLink>
            ) : (
              <TransitionLink
                href={HARBOR_URLS.cv}
                targetSurface="cv"
                className={cvTileClass}
              >
                <span className="font-mono text-[10px] opacity-80">01</span>
                <span>CV</span>
              </TransitionLink>
            )}

            <TransitionLink
              href={HARBOR_URLS.art}
              targetSurface="art"
              lensOrigin="54% 64%"
              aria-current={activeRoute === 'art' ? 'page' : undefined}
              onMouseEnter={() => onBerthFocus?.('art')}
              onMouseLeave={() => onBerthFocus?.(null)}
              onFocus={() => onBerthFocus?.('art')}
              onBlur={() => onBerthFocus?.(null)}
              className={artTileClass}
            >
              <span className="font-mono text-[10px] opacity-80">02</span>
              <span>ART.</span>
            </TransitionLink>

            {showSpaceLink && (
              <TransitionLink
                href={HARBOR_URLS.space}
                targetSurface="space"
                aria-current={activeRoute === 'space' ? 'page' : undefined}
                className={spaceTileClass}
              >
                SPACE.
              </TransitionLink>
            )}
          </nav>
        </div>
      </div>

      {coordinate && (
        <div className="mt-2 flex items-center gap-2 md:hidden">
          <span className="font-mono text-[11px] tracking-[0.08em] text-pure-mat/85">
            {coordinate}
          </span>
          <span aria-hidden="true" className="h-px flex-1 bg-pure-mat/35" />
        </div>
      )}
    </header>
  );
}
