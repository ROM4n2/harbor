import { useEffect } from 'react';
import { X } from 'lucide-react';
import type { ArtworkItem } from '../types/content';

interface ArtworkLightboxProps {
  artwork: ArtworkItem | null;
  onClose: () => void;
}

export function ArtworkLightbox({ artwork, onClose }: ArtworkLightboxProps) {
  useEffect(() => {
    if (!artwork) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [artwork, onClose]);

  if (!artwork) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="artwork-lightbox-title"
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-stone-200 bg-stone-50 p-6 text-stone-900 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium tracking-wider text-stone-500">
              {artwork.category} · {artwork.year}
            </p>
            <h2 id="artwork-lightbox-title" className="mt-1 text-xl font-semibold text-stone-900">
              {artwork.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="rounded-lg border border-stone-300 p-2 text-stone-600 transition hover:border-stone-500 hover:text-stone-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 overflow-hidden rounded-xl border border-stone-200 bg-white">
          <img
            src={artwork.coverUrl}
            alt={artwork.title}
            className="max-h-[52vh] w-full object-cover"
          />
        </div>

        <p className="mt-4 text-sm leading-relaxed text-stone-700">{artwork.description}</p>

        <div className="mt-4 flex flex-wrap gap-2">
          {artwork.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-stone-300 bg-stone-100 px-3 py-1 text-xs text-stone-700"
            >
              {tag}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
