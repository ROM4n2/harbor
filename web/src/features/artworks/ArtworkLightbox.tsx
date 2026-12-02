import { X } from 'lucide-react';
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
  onClose: () => void;
}

export function ArtworkLightbox({ artwork, onClose }: ArtworkLightboxProps) {
  return (
    <Dialog open={Boolean(artwork)} onOpenChange={(open) => !open && onClose()}>
      {artwork && (
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <div>
              <p className="text-xs font-medium tracking-wider text-stone-500">
                {artwork.category} · {artwork.year}
              </p>
              <DialogTitle className="mt-1">{artwork.title}</DialogTitle>
            </div>
            <DialogClose
              aria-label="关闭"
              className="rounded-lg border border-stone-300 p-2 text-stone-600 transition hover:border-stone-500 hover:text-stone-900"
            >
              <X className="h-4 w-4" />
            </DialogClose>
          </DialogHeader>

          <div className="mt-4 overflow-hidden rounded-xl border border-stone-200 bg-white">
            <img
              src={artwork.coverUrl}
              alt={artwork.title}
              className="max-h-[52vh] w-full object-cover"
            />
          </div>

          <DialogDescription className="mt-4 leading-relaxed text-stone-700">
            {artwork.description}
          </DialogDescription>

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
        </DialogContent>
      )}
    </Dialog>
  );
}
