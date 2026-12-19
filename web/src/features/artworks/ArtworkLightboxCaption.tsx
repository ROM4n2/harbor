import type { CSSProperties } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ArtworkItem } from '@/shared/types/content';

interface ArtworkLightboxCaptionProps {
  renderedArtwork: ArtworkItem;
  canNavigate: boolean;
  sideArrowsFit: boolean;
  captionStyle: CSSProperties;
  chromeOpacityStyle: CSSProperties;
  handleStep: (direction: -1 | 1) => void;
}

export function ArtworkLightboxCaption({
  renderedArtwork,
  canNavigate,
  sideArrowsFit,
  captionStyle,
  chromeOpacityStyle,
  handleStep,
}: ArtworkLightboxCaptionProps) {
  return (
    <>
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
    </>
  );
}
