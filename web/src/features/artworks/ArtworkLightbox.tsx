import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { ArtworkItem } from '@/shared/types/content';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';

interface ArtworkLightboxProps {
  artwork: ArtworkItem | null;
  artworks?: readonly ArtworkItem[];
  onSelectArtwork?: (artwork: ArtworkItem) => void;
  onClose: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.5;

export function ArtworkLightbox({
  artwork,
  artworks,
  onSelectArtwork,
  onClose,
}: ArtworkLightboxProps) {
  const [zoom, setZoom] = useState(1);
  const [viewportEl, setViewportEl] = useState<HTMLDivElement | null>(null);

  const currentIndex =
    artwork && artworks && artworks.length > 1
      ? artworks.findIndex((item) => item.id === artwork.id)
      : -1;
  const canNavigate = currentIndex >= 0 && Boolean(artworks && onSelectArtwork);

  useEffect(() => {
    setZoom(1);
  }, [artwork?.id]);

  useEffect(() => {
    if (!artwork || !canNavigate || !artworks || !onSelectArtwork) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        const prevIndex = (currentIndex - 1 + artworks.length) % artworks.length;
        onSelectArtwork(artworks[prevIndex]);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        const nextIndex = (currentIndex + 1) % artworks.length;
        onSelectArtwork(artworks[nextIndex]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [artwork, artworks, canNavigate, currentIndex, onSelectArtwork]);

  const handleStep = (delta: -1 | 1) => {
    if (!canNavigate || !artworks || !onSelectArtwork) return;
    const nextIndex = (currentIndex + delta + artworks.length) % artworks.length;
    onSelectArtwork(artworks[nextIndex]);
  };

  const clampZoom = (next: number) =>
    Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next)) * 100) / 100;

  useEffect(() => {
    if (!viewportEl) return;

    const handleNativeWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaY < 0 ? 0.25 : -0.25;
      setZoom((prev) => clampZoom(prev + delta));
    };

    viewportEl.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => {
      viewportEl.removeEventListener('wheel', handleNativeWheel);
    };
  }, [viewportEl]);

  return (
    <Dialog open={Boolean(artwork)} onOpenChange={(open) => !open && onClose()}>
      {artwork && (
        <DialogContent
          tone="neutral"
          layout="modal"
          className="neutral-surface max-w-5xl border-pure-mat/20 bg-lightbox-bg p-5 text-pure-mat sm:p-7"
        >
          <DialogHeader className="border-b border-pure-mat/15 pb-4">
            <div className="space-y-1">
              <DialogTitle className="font-sans text-xl font-semibold tracking-normal text-pure-mat sm:text-2xl">
                {artwork.title}
              </DialogTitle>
              <p className="font-mono text-xs font-medium tracking-[0.08em] text-neutral-400">
                {artwork.category} · {artwork.year}
                {canNavigate && artworks
                  ? ` · ${String(currentIndex + 1).padStart(2, '0')} / ${String(artworks.length).padStart(2, '0')}`
                  : ''}
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="缩小"
                onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
                disabled={zoom <= MIN_ZOOM}
                className="rounded-none border border-pure-mat/25 bg-ink-black p-2 text-pure-mat transition-colors duration-150 hover:border-pure-mat disabled:opacity-40"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span
                data-zoom-level={String(zoom)}
                className="min-w-[52px] text-center font-mono text-xs text-neutral-300"
              >
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="放大"
                onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
                disabled={zoom >= MAX_ZOOM}
                className="rounded-none border border-pure-mat/25 bg-ink-black p-2 text-pure-mat transition-colors duration-150 hover:border-pure-mat disabled:opacity-40"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              {zoom > 1 && (
                <button
                  type="button"
                  aria-label="重置缩放"
                  onClick={() => setZoom(1)}
                  className="rounded-none border border-pure-mat/25 bg-ink-black p-2 text-pure-mat transition-colors duration-150 hover:border-pure-mat"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
              <DialogClose
                aria-label="关闭"
                className="ml-1 rounded-none border border-pure-mat/40 bg-ink-black p-2 text-pure-mat transition-colors duration-150 hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black"
              >
                <X className="h-4 w-4" />
              </DialogClose>
            </div>
          </DialogHeader>

          {/* 0-degree flat lossless neutral viewing frame — 100% pure #FFFFFF matboard on #121212 */}
          <div className="relative mt-5">
            <div
              ref={setViewportEl}
              data-lightbox-viewport="true"
              className="flex max-h-[62vh] min-h-[280px] items-center justify-center overflow-auto rounded-none border border-pure-mat/15 bg-gallery-void p-4 sm:p-6"
            >
              <div
                key={artwork.id}
                data-lightbox-artwork-id={artwork.id}
                className="harbor-lightbox-frame"
              >
                <div
                  style={{
                    transform: `scale(${zoom})`,
                    transformOrigin: 'center center',
                    transition: 'transform 180ms var(--ease-cinema)',
                  }}
                  className="bg-pure-mat p-2.5 sm:p-3.5"
                >
                  <img
                    src={artwork.coverUrl}
                    alt={artwork.title}
                    className="block max-h-[52vh] w-auto max-w-full object-contain"
                  />
                </div>
              </div>
            </div>

            {canNavigate && (
              <>
                <button
                  type="button"
                  aria-label="上一件作品"
                  onClick={() => handleStep(-1)}
                  className="absolute top-1/2 left-2 -translate-y-1/2 rounded-none border border-pure-mat/30 bg-ink-black/85 p-2.5 text-pure-mat transition-colors duration-150 hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  aria-label="下一件作品"
                  onClick={() => handleStep(1)}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-none border border-pure-mat/30 bg-ink-black/85 p-2.5 text-pure-mat transition-colors duration-150 hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}
          </div>

          <div
            key={artwork.id}
            className="harbor-fade-enter mt-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-start"
          >
            <DialogDescription className="max-w-[65ch] text-[15px] leading-[1.72] text-neutral-200">
              {artwork.description}
            </DialogDescription>

            {artwork.tags.length > 0 && (
              <div className="flex shrink-0 flex-wrap gap-1.5">
                {artwork.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-none border border-pure-mat/20 bg-ink-black px-2.5 py-1 font-mono text-xs text-neutral-300"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
