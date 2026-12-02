import { useState } from 'react';
import { QueryClientProvider, useQuery, type QueryClient } from '@tanstack/react-query';
import { Palette, RefreshCw, Sparkles } from 'lucide-react';
import { ArtworkGallery, filterPublicArtworks } from '@/features/artworks/ArtworkGallery';
import { ArtworkLightbox } from '@/features/artworks/ArtworkLightbox';
import { HarborApiError, fetchPublicArtworks } from '@/shared/api/harborApi';
import { createHarborQueryClient } from '@/shared/query/queryClient';
import type { ArtworkItem } from '@/shared/types/content';
import { Button } from '@/shared/ui/button';

function ArtGalleryShell() {
  const [selectedArtwork, setSelectedArtwork] = useState<ArtworkItem | null>(null);
  const { data, isPending, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['public-artworks'],
    queryFn: ({ signal }) => fetchPublicArtworks(signal),
  });

  const publicArtworks = filterPublicArtworks(data?.items ?? []);
  const errorMessage = error instanceof HarborApiError
    ? error.message
    : '作品集服务暂不可用，请稍后重试';

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <header className="border-b border-stone-200 bg-stone-50/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5 text-amber-700" />
            <span className="font-semibold tracking-tight text-stone-900">
              Harbor Studio · 公开设计作品集
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3 py-1 text-xs text-stone-600">
            <Sparkles className="h-3.5 w-3.5 text-amber-600" />
            视觉设计 / 交互原型 / 概念插画
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-10 px-6 py-10">
        <section className="max-w-2xl space-y-3">
          <h1 className="text-3xl font-bold tracking-tight text-stone-900 sm:text-4xl">
            以克制版式与细腻光影，记录视觉与空间实验
          </h1>
          <p className="text-base leading-relaxed text-stone-600">
            独立公开作品展示区，聚焦品牌视觉系统、数字界面草图与插画氛围探索。点击任意作品可进入大图与创作说明视图。
          </p>
        </section>

        {isPending ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-500">
            正在从服务端加载公开作品…
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-800 sm:flex-row sm:items-center"
          >
            <div className="space-y-1">
              <p className="text-sm font-semibold">作品加载失败</p>
              <p className="text-sm">{errorMessage}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重新加载
            </Button>
          </div>
        ) : publicArtworks.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-12 text-center text-sm text-stone-500">
            暂无公开作品，敬请期待。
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
