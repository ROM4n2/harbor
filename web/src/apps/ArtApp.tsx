import { useState } from 'react';
import { QueryClientProvider, useQuery, type QueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { ArtworkGallery, filterPublicArtworks } from '@/features/artworks/ArtworkGallery';
import { ArtworkLightbox } from '@/features/artworks/ArtworkLightbox';
import { HarborApiError, fetchPublicArtworks } from '@/shared/api/harborApi';
import { createHarborQueryClient } from '@/shared/query/queryClient';
import type { ArtworkItem } from '@/shared/types/content';
import { Button } from '@/shared/ui/button';

function StudioDripRule() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 132 12"
      className="mt-0.5 h-3 w-32 text-cobalt-run"
      fill="currentColor"
    >
      <path d="M0 1.5H132V3H125C123.3 3 122.6 4.2 122.6 6.5C122.6 8.5 121.6 11 120 11C118.4 11 117.4 8.5 117.4 6.5C117.4 4.2 116.7 3 115 3H0V1.5Z" />
    </svg>
  );
}

function ArtGalleryShell() {
  const [selectedArtwork, setSelectedArtwork] = useState<ArtworkItem | null>(null);
  const { data, isPending, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['public-artworks'],
    queryFn: ({ signal }) => fetchPublicArtworks(signal),
  });

  const publicArtworks = filterPublicArtworks(data?.items ?? []);
  const errorMessage =
    error instanceof HarborApiError
      ? error.message
      : '作品集服务暂不可用，请稍后重试';

  return (
    <div className="kiln-shelf-surface min-h-screen text-glassy-sapphire">
      <header className="sticky top-0 z-30 border-b border-thin-flow bg-shelf/92 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex flex-col">
            <span className="font-display text-xl font-bold tracking-[0.02em] text-cobalt-run">
              Harbor Studio · 公开设计作品集
            </span>
            <StudioDripRule />
          </div>
          <span className="font-mono text-xs font-medium tracking-[0.06em] text-kiln-slate">
            视觉设计 / 交互原型 / 概念插画
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-10 px-6 py-10 sm:py-12">
        <section className="max-w-3xl space-y-3 border-b border-ash pb-8">
          <h1 className="text-balance font-display text-[clamp(1.9rem,4vw,3rem)] font-bold leading-[1.15] tracking-[-0.015em] text-cobalt-run">
            以克制版式与细腻光影，记录视觉与空间实验
          </h1>
          <p className="max-w-[65ch] text-[15px] leading-[1.72] text-glassy-sapphire">
            独立公开作品展示区，聚焦品牌视觉系统、数字界面草图与插画氛围探索。每件作品均置于中性素陶卡纸之上，点击即可进入完整大图与创作说明。
          </p>
        </section>

        {isPending ? (
          <div className="space-y-6">
            <p className="font-mono text-xs tracking-[0.06em] text-kiln-slate">
              正在从服务端加载公开作品…
            </p>
            <div className="grid gap-7 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
              {[0, 1, 2].map((slot) => (
                <div
                  key={slot}
                  className="rounded-md border border-ash bg-ceramic-paper p-3"
                >
                  <div className="aspect-[4/3] animate-pulse rounded-sm bg-shelf" />
                  <div className="mt-4 space-y-2 px-1 pb-2">
                    <div className="h-4 w-2/3 animate-pulse rounded-sm bg-shelf" />
                    <div className="h-3 w-1/3 animate-pulse rounded-sm bg-shelf" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="flex flex-col items-start justify-between gap-4 rounded-md border border-oxide-border bg-oxide-alert-bg p-6 text-oxide-alert sm:flex-row sm:items-center"
          >
            <div className="space-y-1">
              <p className="text-sm font-semibold">作品加载失败</p>
              <p className="text-sm">{errorMessage}</p>
            </div>
            <Button
              size="sm"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重新加载
            </Button>
          </div>
        ) : publicArtworks.length === 0 ? (
          <div className="rounded-md border border-ash bg-ceramic-paper px-8 py-14 text-center">
            <p className="text-base font-medium text-glassy-sapphire">
              暂无公开作品，敬请期待。
            </p>
            <p className="mt-2 font-mono text-xs tracking-[0.08em] text-kiln-slate">
              LIVE GALLERY · 0 ITEMS PUBLISHED
            </p>
          </div>
        ) : (
          <ArtworkGallery
            artworks={publicArtworks}
            onSelectArtwork={setSelectedArtwork}
          />
        )}
      </main>

      <ArtworkLightbox artwork={selectedArtwork} onClose={() => setSelectedArtwork(null)} />
    </div>
  );
}

interface ArtAppProps {
  queryClient?: QueryClient;
}

export function ArtApp({ queryClient }: ArtAppProps) {
  const [client] = useState(() => queryClient ?? createHarborQueryClient());

  return (
    <QueryClientProvider client={client}>
      <ArtGalleryShell />
    </QueryClientProvider>
  );
}
