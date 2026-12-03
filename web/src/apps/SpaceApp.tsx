import { useCallback, useEffect, useState } from 'react';
import {
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { LogOut, Shield } from 'lucide-react';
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

function SpaceDripRule() {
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
      setStudioNotice(null);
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
      setStudioNotice(null);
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
      setStudioNotice(null);
    },
    onError: (err) => {
      setStudioNotice(null);
      setStudioError(err instanceof HarborApiError ? err.message : '删除作品失败');
    },
  });

  if (meQuery.isPending) {
    return (
      <div className="kiln-shelf-surface flex min-h-screen items-center justify-center font-mono text-xs tracking-[0.06em] text-kiln-slate">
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
    <div className="kiln-shelf-surface min-h-screen text-glassy-sapphire">
      <Tabs value={effectiveTab} onValueChange={(value) => setActiveTab(value as ActiveTab)}>
        <header className="sticky top-0 z-30 border-b border-thin-flow bg-shelf/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div>
              <h1 className="font-display text-xl font-bold leading-snug tracking-[0.02em] text-cobalt-run">
                Harbor Space · 伴侣共创工作台
              </h1>
              <SpaceDripRule />
              <p className="mt-1 font-mono text-xs text-kiln-slate">
                当前登录：{user.username}（{user.role === 'owner' ? '管理员' : '共创伴侣'}）
              </p>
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
            <p
              role="alert"
              className="rounded-md border border-oxide-border bg-oxide-alert-bg px-4 py-3 text-sm font-medium text-oxide-alert"
            >
              {activeStudioError}
            </p>
          )}
          {studioNotice && (
            <p className="rounded-md border border-cobalt-run bg-drip-ghost px-4 py-3 text-sm font-medium text-glassy-sapphire">
              {studioNotice}
            </p>
          )}

          <TabsContent value="studio" className="space-y-10">
            <PublishArtworkForm
              limits={limitsQuery.data ?? null}
              busy={publishMutation.isPending}
              onValidationError={setStudioError}
              onPublish={async (formData) => {
                setStudioNotice(null);
                await publishMutation.mutateAsync(formData);
              }}
            />

            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-thin-flow pb-3.5">
                <h2 className="font-display text-2xl font-bold leading-snug text-glassy-sapphire">
                  全部作品（共 <span className="font-mono text-cobalt-run">{counts.total}</span> 件 · 公开{' '}
                  <span className="font-mono text-cobalt-run">{counts.public}</span> · 私密{' '}
                  <span className="font-mono text-kiln-slate">{counts.private}</span>）
                </h2>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['all', '全部'],
                      ['public', '仅公开'],
                      ['private', '仅私密'],
                    ] as const
                  ).map(([val, label]) => {
                    const isActive = visibilityFilter === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => setVisibilityFilter(val)}
                        className={
                          isActive
                            ? 'rounded-pill border border-cobalt-run bg-drip-ghost px-3.5 py-1 font-mono text-xs font-semibold text-glassy-sapphire transition-colors duration-150'
                            : 'rounded-pill border border-ash bg-ceramic-paper px-3.5 py-1 font-mono text-xs font-medium text-kiln-slate transition-colors duration-150 hover:border-cobalt-run hover:text-glassy-sapphire'
                        }
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {visibleArtworks.length === 0 ? (
                <p className="rounded-md border border-ash bg-ceramic-paper p-10 text-center text-sm text-kiln-slate">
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
