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
          <DialogHeader className="border-b border-ash pb-4">
            <div className="space-y-1">
              <DialogTitle>{artwork.title}</DialogTitle>
              <p className="font-mono text-xs font-medium tracking-[0.06em] text-kiln-slate">
                {artwork.category} · {artwork.year}
              </p>
            </div>
            <DialogClose
              aria-label="关闭"
              className="rounded-md border border-kiln-slate bg-shelf p-2 text-glassy-sapphire transition-colors duration-150 hover:border-cobalt-run hover:bg-drip-ghost"
            >
              <X className="h-4 w-4" />
            </DialogClose>
          </DialogHeader>

          {/* Neutral Ceramic Paper matboard without any color tint or aggressive crop */}
          <div className="mt-5 flex items-center justify-center overflow-hidden rounded-md border border-ash bg-ceramic-paper p-2">
            <img
              src={artwork.coverUrl}
              alt={artwork.title}
              className="max-h-[58vh] w-full object-contain"
            />
          </div>

          <DialogDescription className="mt-5 text-[15px] leading-[1.72] text-glassy-sapphire">
            {artwork.description}
          </DialogDescription>

          {artwork.tags.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-ash pt-4">
              {artwork.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-sm border border-ash bg-shelf px-2.5 py-1 font-mono text-xs text-kiln-slate"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}
