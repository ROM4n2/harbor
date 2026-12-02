import { useCallback, useEffect, useState } from 'react';
import {
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { LogOut, Shield, Sparkles } from 'lucide-react';
import { AuditLogPanel } from '@/features/audit/AuditLogPanel';
import { LoginPanel } from '@/features/auth/LoginPanel';
import { ArtworkLightbox } from '@/features/artworks/ArtworkLightbox';
import { ArtworkEditorCard } from '@/features/studio/ArtworkEditorCard';
import { PublishArtworkForm } from '@/features/studio/PublishArtworkForm';
import {
  HarborApiError,
  createArtwork,
  deleteArtwork,
  fetchMe,
  fetchMetaLimits,
  fetchSpaceArtworks,
  login,
  logout,
  logoutAll,
  updateArtwork,
} from '@/shared/api/harborApi';
import { createHarborQueryClient } from '@/shared/query/queryClient';
import type {
  ArtworkItem,
  ArtworkUpdatePayload,
  ArtworkVisibility,
  HarborUser,
} from '@/shared/types/content';
import { Button } from '@/shared/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';

type ActiveTab = 'studio' | 'audit';
type VisibilityFilter = 'all' | ArtworkVisibility;

function SpaceWorkspace() {
  const queryClient = useQueryClient();
  const [authError, setAuthError] = useState<string | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState(0);
  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>('all');
  const [activeTab, setActiveTab] = useState<ActiveTab>('studio');
  const [studioError, setStudioError] = useState<string | null>(null);
  const [studioNotice, setStudioNotice] = useState<string | null>(null);
  const [selectedArtwork, setSelectedArtwork] = useState<ArtworkItem | null>(null);

  const countingDown = countdownSeconds > 0;
  useEffect(() => {
    if (!countingDown) return;
    const timer = window.setInterval(() => {
      setCountdownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countingDown]);

  const meQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: ({ signal }) => fetchMe(signal),
  });
  const user: HarborUser | null = meQuery.data ?? null;

  const resetPrivateSessionState = useCallback(() => {
    queryClient.removeQueries({ queryKey: ['space'] });
    queryClient.removeQueries({ queryKey: ['audit-logs'] });
    queryClient.removeQueries({ queryKey: ['meta'] });
    setSelectedArtwork(null);
    setActiveTab('studio');
    setStudioError(null);
    setStudioNotice(null);
  }, [queryClient]);

  useEffect(() => {
    if (meQuery.data === null) {
      resetPrivateSessionState();
    }
  }, [meQuery.data, resetPrivateSessionState]);

  const limitsQuery = useQuery({
    queryKey: ['meta', 'limits'],
    queryFn: ({ signal }) => fetchMetaLimits(signal),
    enabled: Boolean(user),
  });

  const artworksQuery = useQuery({
    queryKey: ['space', 'artworks'],
    queryFn: ({ signal }) => fetchSpaceArtworks(undefined, signal),
    enabled: Boolean(user),
  });

  const clearPrivateSessionCache = () => {
    queryClient.setQueryData(['auth', 'me'], null);
    resetPrivateSessionState();
    setAuthError(null);
  };

  const loginMutation = useMutation({
    mutationFn: ({ username, password }: { username: string; password: string }) =>
      login(username, password),
    onSuccess: (signedIn) => {
      setAuthError(null);
      setStudioError(null);
      setCountdownSeconds(0);
      queryClient.setQueryData(['auth', 'me'], signedIn);
    },
    onError: (err) => {
      if (err instanceof HarborApiError) {
        if (err.status === 429 && err.retryAfterSeconds) {
          setCountdownSeconds(err.retryAfterSeconds);
        }
        setAuthError(err.message);
      } else {
        setAuthError('登录请求异常，请稍后重试');
      }
    },
  });

  const logoutMutation = useMutation({
    mutationFn: (allDevices: boolean) => (allDevices ? logoutAll() : logout()),
    onSuccess: clearPrivateSessionCache,
    onError: (err) => {
      if (err instanceof HarborApiError && err.status === 401) {
        clearPrivateSessionCache();
        return;
      }
      setStudioError(err instanceof HarborApiError ? err.message : '退出登录失败');
    },
  });

  const publishMutation = useMutation({
    mutationFn: (formData: FormData) => createArtwork(formData),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['space', 'artworks'] });
      setStudioError(null);
      setStudioNotice(
        created.visibility === 'public'
          ? '已发布并同步到公开作品集 art.'
          : '已保存至两人私密草稿区',
      );
    },
    onError: (err) => {
      setStudioError(err instanceof HarborApiError ? err.message : '作品发布失败，请稍后重试');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: ArtworkUpdatePayload }) =>
      updateArtwork(id, patch),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['space', 'artworks'] });
      setStudioError(null);
    },
    onError: (err) => {
      setStudioNotice(null);
      setStudioError(err instanceof HarborApiError ? err.message : '更新作品失败');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteArtwork(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['space', 'artworks'] });
      setStudioError(null);
    },
    onError: (err) => {
      setStudioNotice(null);
      setStudioError(err instanceof HarborApiError ? err.message : '删除作品失败');
    },
  });

  if (meQuery.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 text-sm text-stone-600">
        正在校验会话状态…
      </div>
    );
  }

  if (!user) {
    const checkError = meQuery.error
      ? meQuery.error instanceof HarborApiError
        ? meQuery.error.message
        : '会话状态检查失败'
      : null;

    return (
      <LoginPanel
        busy={loginMutation.isPending}
        authError={authError ?? checkError}
        countdownSeconds={countdownSeconds}
        onSubmit={async (username, password) => {
          try {
            await loginMutation.mutateAsync({ username, password });
          } catch {
            // Error handled in loginMutation.onError
          }
        }}
      />
    );
  }

  const artworks = artworksQuery.data?.items ?? [];
  const counts = artworksQuery.data?.counts ?? { public: 0, private: 0, total: 0 };
  const visibleArtworks =
    visibilityFilter === 'all'
      ? artworks
      : artworks.filter((item) => item.visibility === visibilityFilter);

  const queryError = artworksQuery.error ?? limitsQuery.error;
  const activeStudioError =
    studioError ??
    (queryError
      ? queryError instanceof HarborApiError
        ? queryError.message
        : '加载工作台数据失败'
      : null);
  const effectiveTab: ActiveTab = user.role === 'owner' ? activeTab : 'studio';
  const cardBusy = updateMutation.isPending || deleteMutation.isPending;

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <Tabs value={effectiveTab} onValueChange={(value) => setActiveTab(value as ActiveTab)}>
        <header className="border-b border-stone-200 bg-white/90 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div className="flex items-center gap-3">
              <Sparkles className="h-5 w-5 text-amber-700" />
              <div>
                <h1 className="text-base font-semibold text-stone-900">Harbor Space · 伴侣共创工作台</h1>
                <p className="text-xs text-stone-500">
                  当前登录：{user.username}（{user.role === 'owner' ? '管理员' : '共创伴侣'}）
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <TabsList>
                <TabsTrigger value="studio">创作与管理</TabsTrigger>
                {user.role === 'owner' && (
                  <TabsTrigger value="audit">
                    <Shield className="h-3.5 w-3.5" /> 审计日志
                  </TabsTrigger>
                )}
              </TabsList>
              <Button
                variant="outline"
                size="sm"
                onClick={() => logoutMutation.mutate(false)}
              >
                <LogOut className="h-3.5 w-3.5" /> 退出登录
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => logoutMutation.mutate(true)}
              >
                全端下线
              </Button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl space-y-8 px-6 py-8">
          {activeStudioError && (
            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {activeStudioError}
            </p>
          )}
          {studioNotice && (
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {studioNotice}
            </p>
          )}

          <TabsContent value="studio" className="space-y-8">
            <PublishArtworkForm
              limits={limitsQuery.data ?? null}
              busy={publishMutation.isPending}
              onValidationError={setStudioError}
              onPublish={async (formData) => {
                setStudioNotice(null);
                await publishMutation.mutateAsync(formData);
              }}
            />

            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <h2 className="text-lg font-semibold text-stone-900">
                  全部作品（共 {counts.total} 件 · 公开 {counts.public} · 私密 {counts.private}）
                </h2>
                <div className="flex gap-2">
                  {(
                    [
                      ['all', '全部'],
                      ['public', '仅公开'],
                      ['private', '仅私密'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setVisibilityFilter(val)}
                      className={
                        visibilityFilter === val
                          ? 'rounded-full bg-stone-900 px-3.5 py-1 text-xs font-medium text-white'
                          : 'rounded-full border border-stone-300 bg-white px-3.5 py-1 text-xs text-stone-700'
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {visibleArtworks.length === 0 ? (
                <p className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                  当前筛选条件下暂无作品。
                </p>
              ) : (
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleArtworks.map((artwork) => (
                    <ArtworkEditorCard
                      key={artwork.id}
                      artwork={artwork}
                      busy={cardBusy}
                      onUpdate={async (id, patch) => {
                        await updateMutation.mutateAsync({ id, patch });
                      }}
                      onDelete={async (id) => {
                        await deleteMutation.mutateAsync(id);
                      }}
                      onPreview={setSelectedArtwork}
                    />
                  ))}
                </div>
              )}
            </section>
          </TabsContent>

          {user.role === 'owner' && (
            <TabsContent value="audit">
              <AuditLogPanel />
            </TabsContent>
          )}
        </main>
      </Tabs>

      <ArtworkLightbox artwork={selectedArtwork} onClose={() => setSelectedArtwork(null)} />
    </div>
  );
}

interface SpaceAppProps {
  queryClient?: QueryClient;
}

export function SpaceApp({ queryClient }: SpaceAppProps) {
  const [client] = useState(() => queryClient ?? createHarborQueryClient());

  return (
    <QueryClientProvider client={client}>
      <SpaceWorkspace />
    </QueryClientProvider>
  );
}
