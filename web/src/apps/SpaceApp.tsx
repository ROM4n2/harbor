import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Link, useMatch } from 'react-router';
import {
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { Layers, LogOut, Shield, X } from 'lucide-react';
import { ArtworkLightbox } from '@/features/artworks/ArtworkLightbox';
import { AuditLogPanel } from '@/features/audit/AuditLogPanel';
import { LoginPanel } from '@/features/auth/LoginPanel';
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
import { cn } from '@/shared/lib/utils';
import { createHarborQueryClient } from '@/shared/query/queryClient';
import { HarborTopBar } from '@/shared/stage/HarborTopBar';
import { TransitionProvider, useHarborTransition } from '@/shared/stage/TransitionContext';
import { ViewportStage, type StageMetrics } from '@/shared/stage/ViewportStage';
import { geometryManifest } from '@/shared/stage/geometry';
import type {
  ArtworkItem,
  ArtworkUpdatePayload,
  ArtworkVisibility,
  HarborUser,
} from '@/shared/types/content';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';

const LanternGame = lazy(() => import('@/features/game/LanternGame'));

type VisibilityFilter = 'all' | ArtworkVisibility;

function useIsCompactViewport(): boolean {
  const [compact, setCompact] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(max-width: 767px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (event: MediaQueryListEvent) => setCompact(event.matches);
    setCompact(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return compact;
}

function SpaceWorkspace() {
  const queryClient = useQueryClient();
  const isCompact = useIsCompactViewport();
  const inGame = Boolean(useMatch('/game'));
  const { lensDiveStyle } = useHarborTransition();
  const [authError, setAuthError] = useState<string | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState(0);
  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>('all');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [stackHovered, setStackHovered] = useState(false);
  const [ledgerHovered, setLedgerHovered] = useState(false);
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
    setLibraryOpen(false);
    setAuditOpen(false);
    setStackHovered(false);
    setLedgerHovered(false);
    setVisibilityFilter('all');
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
    enabled: Boolean(user) && !inGame,
  });

  const artworksQuery = useQuery({
    queryKey: ['space', 'artworks'],
    queryFn: ({ signal }) => fetchSpaceArtworks(undefined, signal),
    enabled: Boolean(user) && !inGame,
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
      setAuditOpen(false);
      setLibraryOpen(false);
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
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: ['space', 'artworks'] });
      setSelectedArtwork((prev) => (prev?.id === updated.id ? updated : prev));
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
    onSuccess: async (deletedId) => {
      await queryClient.invalidateQueries({ queryKey: ['space', 'artworks'] });
      setSelectedArtwork((prev) => (prev?.id === deletedId ? null : prev));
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
      <div className="flex min-h-screen items-center justify-center bg-concrete-base font-mono text-xs tracking-[0.08em] text-pure-mat">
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

  if (inGame) {
    return (
      <Suspense fallback={<div className="min-h-dvh bg-[#11182f] text-center text-white">正在展开三城纸景…</div>}>
        <LanternGame key={user.id} userId={user.id} onExpired={clearPrivateSessionCache} />
      </Suspense>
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

  const isOwner = user.role === 'owner';
  const cardBusy = updateMutation.isPending || deleteMutation.isPending;

  const plate = geometryManifest.plates['space-desktop'];
  const zones = plate.flat_zones_0deg;

  const stackPrints = artworks.slice(0, 3);

  const gameLink = (
    <Link to="/game" className="inline-flex items-center gap-2 border border-current px-3 py-1.5 text-sm hover:underline">
      三城游记 <span aria-hidden="true">↗</span>
    </Link>
  );
  const sessionActions = (
    <div className="flex items-center gap-1.5">
      {!isCompact && gameLink}
      <span className="hidden rounded-none border border-pure-mat/30 bg-ink-black/70 px-2.5 py-1.5 font-mono text-[11px] text-pure-mat lg:inline-block">
        {user.username} · {isOwner ? 'OWNER' : 'PARTNER'}
      </span>
      <button
        type="button"
        onClick={() => logoutMutation.mutate(false)}
        className="inline-flex items-center gap-1 rounded-none border border-pure-mat/35 bg-ink-black/80 px-2.5 py-1.5 font-mono text-[11px] text-pure-mat transition-colors duration-150 hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black"
      >
        <LogOut className="h-3 w-3" />
        <span>退出登录</span>
      </button>
      <button
        type="button"
        onClick={() => logoutMutation.mutate(true)}
        className="hidden rounded-none border border-pure-mat/35 bg-ink-black/80 px-2.5 py-1.5 font-mono text-[11px] text-pure-mat transition-colors duration-150 hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black sm:inline-flex"
      >
        全端下线
      </button>
    </div>
  );

  // Desktop 0-deg flat curatorial desk overlay (zero matrix3d)
  const renderDeskOverlay = (metrics: StageMetrics) => {
    const matLeft = zones.new_work_mat_zone.x * 100;
    const matTop = zones.new_work_mat_zone.y * 100;
    const matW = zones.new_work_mat_zone.w * 100;
    const combinedH =
      (zones.three_step_slip_bar.y + zones.three_step_slip_bar.h - zones.new_work_mat_zone.y) * 100;

    const stackLeft = zones.prints_library_stack.x * 100;
    const stackTop = zones.prints_library_stack.y * 100;
    const stackW = zones.prints_library_stack.w * 100;
    const stackH = zones.prints_library_stack.h * 100;

    const ledgerLeft = zones.owner_audit_ledger.x * 100;
    const ledgerTop = zones.owner_audit_ledger.y * 100;
    const ledgerW = zones.owner_audit_ledger.w * 100;
    const ledgerH = zones.owner_audit_ledger.h * 100;

    const noTilt = metrics.reducedMotion;

    return (
      <>
        {/* Zone 1 & 2: Left Pure-White Archival Matboard + Equal-Width 01|02|03 Bottom Slip Bar */}
        <div
          style={{
            position: 'absolute',
            left: `${matLeft}%`,
            top: `${matTop}%`,
            width: `${matW}%`,
            height: `${combinedH}%`,
            animationDelay: '70ms',
          }}
          className="harbor-fade-enter z-10"
        >
          <PublishArtworkForm
            limits={limitsQuery.data ?? null}
            busy={publishMutation.isPending}
            onValidationError={setStudioError}
            onPublish={async (formData) => {
              setStudioNotice(null);
              await publishMutation.mutateAsync(formData);
            }}
          />
        </div>

        {/* Zone 3: Right Real Stacked Prints Library Trigger */}
        <button
          type="button"
          data-prints-stack="true"
          data-stack-fresh={studioNotice ? 'true' : 'false'}
          onClick={() => setLibraryOpen(true)}
          onMouseEnter={() => setStackHovered(true)}
          onMouseLeave={() => setStackHovered(false)}
          onFocus={() => setStackHovered(true)}
          onBlur={() => setStackHovered(false)}
          aria-label={`打开作品库印张堆叠（共 ${counts.total} 件 · 公开 ${counts.public} · 私密 ${counts.private}）`}
          style={{
            position: 'absolute',
            left: `${stackLeft}%`,
            top: `${stackTop}%`,
            width: `${stackW}%`,
            height: `${stackH}%`,
            animationDelay: '140ms',
          }}
          className="harbor-fade-enter group z-10 block rounded-none text-left focus-visible:outline-2 focus-visible:outline-pure-mat"
        >
          {/* Underlying print sheets fanned physically like space-desktop-ref.jpg */}
          <div
            style={{
              transform: noTilt
                ? undefined
                : stackHovered
                  ? 'rotate(20deg) translate(17%, -7%)'
                  : 'rotate(16deg) translate(14%, -4%)',
              transition: noTilt ? 'none' : 'transform 340ms var(--ease-cinema)',
            }}
            className="absolute inset-x-[12%] top-[6%] bottom-[16%] rounded-none border border-neutral-300 bg-[#F2F2F0] p-4"
          >
            {stackPrints[2] ? (
              <img
                src={stackPrints[2].thumbUrl ?? stackPrints[2].coverUrl}
                alt=""
                aria-hidden="true"
                className="h-full w-full object-cover opacity-85"
              />
            ) : (
              <div className="h-full w-full bg-neutral-200" />
            )}
          </div>

          <div
            style={{
              transform: noTilt
                ? undefined
                : stackHovered
                  ? 'rotate(12deg) translate(11%, 1%)'
                  : 'rotate(9deg) translate(9%, 4%)',
              transition: noTilt ? 'none' : 'transform 340ms var(--ease-cinema)',
            }}
            className="absolute inset-x-[10%] top-[10%] bottom-[12%] rounded-none border border-neutral-300 bg-[#F7F7F5] p-4"
          >
            {stackPrints[1] ? (
              <img
                src={stackPrints[1].thumbUrl ?? stackPrints[1].coverUrl}
                alt=""
                aria-hidden="true"
                className="h-full w-full object-cover opacity-92"
              />
            ) : (
              <div className="h-full w-full bg-neutral-300/70" />
            )}
          </div>

          {/* Top front mounted print */}
          <div
            style={{
              transform: noTilt
                ? undefined
                : stackHovered
                  ? 'rotate(0deg) translate(-2%, 6%)'
                  : 'rotate(2deg) translate(-2%, 10%)',
              transition: noTilt
                ? 'none'
                : 'transform 340ms var(--ease-cinema), border-color 220ms var(--ease-kiln)',
            }}
            className={cn(
              'absolute inset-x-[6%] top-[12%] bottom-[10%] flex flex-col rounded-none border bg-pure-mat p-5',
              studioNotice ? 'border-cobalt-run' : 'border-neutral-300',
            )}
          >
            <div className="relative flex-1 overflow-hidden border border-neutral-200 bg-neutral-100">
              {stackPrints[0] ? (
                <img
                  src={stackPrints[0].thumbUrl ?? stackPrints[0].coverUrl}
                  alt={stackPrints[0].title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center">
                  <Layers className="h-6 w-6 text-neutral-400" />
                  <span className="font-mono text-xs text-neutral-500">作品印张堆叠 · 0 件</span>
                </div>
              )}
            </div>

            <div className="mt-2.5 flex items-center gap-2 font-mono text-[11px] text-ink-black">
              <span className="shrink-0 bg-ink-black px-1.5 py-0.5 text-[10px] text-pure-mat">
                {counts.total} 件 ↗
              </span>
              <span className="truncate font-semibold">
                {stackPrints[0]?.title ?? '点击展开作品库'}
              </span>
            </div>
          </div>
        </button>

        {/* Zone 4: Bottom-Right Matte Black Linen Notebook — STRICTLY OWNER ONLY */}
        {isOwner && (
          <button
            type="button"
            data-owner-audit-ledger="true"
            onClick={() => setAuditOpen(true)}
            onMouseEnter={() => setLedgerHovered(true)}
            onMouseLeave={() => setLedgerHovered(false)}
            onFocus={() => setLedgerHovered(true)}
            onBlur={() => setLedgerHovered(false)}
            aria-label="打开 Owner 专属只读审计日志 LOG / 审计"
            style={{
              position: 'absolute',
              left: `${ledgerLeft}%`,
              top: `${ledgerTop}%`,
              width: `${ledgerW}%`,
              height: `${ledgerH}%`,
              transform: noTilt
                ? undefined
                : ledgerHovered
                  ? 'rotate(8.5deg) translateY(-5px)'
                  : 'rotate(11deg)',
              animationDelay: '210ms',
              transition: noTilt
                ? 'none'
                : 'transform 300ms var(--ease-cinema), border-color 180ms var(--ease-kiln)',
            }}
            className="harbor-screen-enter group z-20 flex flex-col justify-center rounded-none border border-neutral-700 bg-[#151618] p-6 text-left hover:border-cobalt-run focus-visible:outline-2 focus-visible:outline-cobalt-run"
          >
            {/* Subtle bookbinding spine crease on left */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-3.5 w-px bg-pure-mat/10"
            />
            <div className="pl-4 select-none">
              <p className="font-mono text-2xl font-bold tracking-[0.06em] text-cobalt-run transition-colors duration-150 group-hover:text-[#4D77FF]">
                LOG/
              </p>
              <p className="mt-1 font-sans text-2xl font-bold tracking-[0.08em] text-cobalt-run transition-colors duration-150 group-hover:text-[#4D77FF]">
                审计
              </p>
              <p className="mt-4 font-mono text-[10px] tracking-[0.08em] text-neutral-400">
                OWNER ONLY · READ-ONLY
              </p>
            </div>
          </button>
        )}
      </>
    );
  };

  return (
    <div
      data-space-desk="true"
      className="min-h-screen bg-concrete-base text-pure-mat"
    >
      {isCompact ? (
        /* Responsive 375px Curatorial Desk Stack */
        <div className="flex min-h-screen flex-col bg-concrete-base">
          <HarborTopBar
            activeRoute="space"
            tone="neutral"
            showSpaceLink={true}
            useApexRouter={false}
            rightExtra={sessionActions}
            className="border-b border-pure-mat/15 bg-ink-black"
          />

          <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-4 py-5">
            <div>{gameLink}</div>
            {activeStudioError && (
              <p
                role="alert"
                className="rounded-none border border-oxide-border bg-oxide-alert-bg px-4 py-3 text-sm font-medium text-oxide-alert"
              >
                {activeStudioError}
              </p>
            )}
            {studioNotice && (
              <p className="rounded-none border border-cobalt-run bg-drip-ghost px-4 py-3 text-sm font-medium text-glassy-sapphire">
                {studioNotice}
              </p>
            )}

            <PublishArtworkForm
              limits={limitsQuery.data ?? null}
              busy={publishMutation.isPending}
              onValidationError={setStudioError}
              onPublish={async (formData) => {
                setStudioNotice(null);
                await publishMutation.mutateAsync(formData);
              }}
            />

            <div className="grid grid-cols-1 gap-2.5 pt-2">
              <button
                type="button"
                data-prints-stack="true"
                onClick={() => setLibraryOpen(true)}
                className="flex items-center justify-between rounded-none border border-pure-mat/30 bg-pure-mat px-4 py-3.5 text-left text-ink-black"
              >
                <span className="font-sans text-sm font-semibold">
                  作品印张库（共 {counts.total} 件 · 公开 {counts.public} / 私密 {counts.private}）
                </span>
                <span className="font-mono text-xs font-bold">管理 ↗</span>
              </button>

              {isOwner && (
                <button
                  type="button"
                  data-owner-audit-ledger="true"
                  onClick={() => setAuditOpen(true)}
                  className="flex items-center justify-between rounded-none border border-cobalt-run bg-[#151618] px-4 py-3.5 text-left text-cobalt-run"
                >
                  <span className="inline-flex items-center gap-2 font-mono text-sm font-bold">
                    <Shield className="h-4 w-4" />
                    <span>LOG / 审计（Owner 专属）</span>
                  </span>
                  <span className="font-mono text-xs">查看 ↗</span>
                </button>
              )}
            </div>
          </main>
        </div>
      ) : (
        /* Desktop 90-deg Overhead Concrete Curatorial Desk */
        <div className="overflow-hidden">
          <div data-lens-stage="true" style={lensDiveStyle}>
            <div className="harbor-lens-enter">
            <ViewportStage
              plateSrc={`/${plate.file}`}
              plateWidth={plate.width}
              plateHeight={plate.height}
              plateAlt="Harbor Space 90° 俯拍清水水泥策展工作桌面"
              backdropColor="#1A1A1A"
              mode="cover"
              renderStageOverlay={renderDeskOverlay}
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
                <HarborTopBar
                  activeRoute="space"
                  tone="neutral"
                  showSpaceLink={true}
                  useApexRouter={false}
                  rightExtra={sessionActions}
                />
              </div>

              {/* Top-center floating feedback notices (errors & publish success) */}
              {(activeStudioError || studioNotice) && (
                <div className="pointer-events-auto absolute top-[68px] left-1/2 z-30 w-full max-w-xl -translate-x-1/2 px-4">
                  {activeStudioError && (
                    <p
                      role="alert"
                      className="harbor-fade-enter rounded-none border border-oxide-border bg-oxide-alert-bg px-4 py-2.5 text-sm font-medium text-oxide-alert"
                    >
                      {activeStudioError}
                    </p>
                  )}
                  {studioNotice && (
                    <p
                      data-studio-notice="true"
                      className="harbor-fade-enter mt-1 rounded-none border border-cobalt-run bg-drip-ghost px-4 py-2.5 text-sm font-medium text-glassy-sapphire"
                    >
                      {studioNotice}
                    </p>
                  )}
                </div>
              )}
            </ViewportStage>
            </div>
          </div>
        </div>
      )}

      {/* 0-deg Sharp Artwork Library & Edit Drawer */}
      <Dialog open={libraryOpen} onOpenChange={setLibraryOpen}>
        <DialogContent
          layout="drawer"
          tone="cobalt"
          className="max-w-4xl border-l border-ink-black bg-shelf text-ink-black"
        >
          <DialogHeader className="border-b border-neutral-300 pb-4">
            <div className="space-y-1">
              <p className="font-mono text-xs font-semibold tracking-[0.08em] text-cobalt-run uppercase">
                HARBOR SPACE · CO-CREATION PRINTS ARCHIVE
              </p>
              <DialogTitle className="text-ink-black">
                全部作品（共 <span className="font-mono text-cobalt-run">{counts.total}</span> 件 ·
                公开 <span className="font-mono text-cobalt-run">{counts.public}</span> · 私密{' '}
                <span className="font-mono text-neutral-600">{counts.private}</span>）
              </DialogTitle>
              <DialogDescription className="text-xs text-neutral-600">
                白名单两人共享策展：可编辑任意作品信息、年份与展墙排序权重，切换公开/私密或确认删除。
              </DialogDescription>
            </div>
            <DialogClose
              aria-label="关闭作品库"
              className="rounded-none border border-neutral-400 bg-pure-mat p-2 text-ink-black transition-colors duration-150 hover:border-ink-black hover:bg-neutral-100"
            >
              <X className="h-4 w-4" />
            </DialogClose>
          </DialogHeader>

          <div className="mt-5 space-y-5">
            {activeStudioError && (
              <p
                role="alert"
                className="rounded-none border border-oxide-border bg-oxide-alert-bg px-4 py-3 text-sm font-medium text-oxide-alert"
              >
                {activeStudioError}
              </p>
            )}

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
                    className={cn(
                      'rounded-none border px-3.5 py-1.5 font-mono text-xs font-semibold transition-colors duration-150',
                      isActive
                        ? 'border-ink-black bg-ink-black text-pure-mat'
                        : 'border-neutral-300 bg-pure-mat text-neutral-700 hover:border-ink-black',
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {visibleArtworks.length === 0 ? (
              <p className="rounded-none border border-neutral-300 bg-pure-mat p-10 text-center text-sm text-neutral-600">
                当前筛选条件下暂无作品。
              </p>
            ) : (
              <div className="grid gap-5 sm:grid-cols-2">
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
          </div>
        </DialogContent>
      </Dialog>

      {/* Owner-Only Read-Only Audit Log Drawer */}
      {isOwner && (
        <Dialog open={auditOpen} onOpenChange={setAuditOpen}>
          <DialogContent
            layout="drawer"
            tone="cobalt"
            className="max-w-3xl border-l border-ink-black bg-shelf text-ink-black"
          >
            <DialogHeader className="border-b border-neutral-300 pb-4">
              <div>
                <p className="font-mono text-xs font-semibold tracking-[0.08em] text-cobalt-run uppercase">
                  OWNER LEDGER · LOG / 审计
                </p>
                <DialogTitle className="text-ink-black">只读安全审计账本</DialogTitle>
                <DialogDescription className="sr-only">
                  管理员专属安全审计记录查询抽屉。
                </DialogDescription>
              </div>
              <DialogClose
                aria-label="关闭审计日志"
                className="rounded-none border border-neutral-400 bg-pure-mat p-2 text-ink-black transition-colors duration-150 hover:border-ink-black hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </DialogClose>
            </DialogHeader>

            <div className="mt-5">
              <AuditLogPanel />
            </div>
          </DialogContent>
        </Dialog>
      )}

      <ArtworkLightbox
        artwork={selectedArtwork}
        artworks={artworks}
        onSelectArtwork={setSelectedArtwork}
        onClose={() => setSelectedArtwork(null)}
      />
    </div>
  );
}

interface SpaceAppProps {
  queryClient?: QueryClient;
  transitionMs?: number;
}

export function SpaceApp({ queryClient, transitionMs }: SpaceAppProps) {
  const [client] = useState(() => queryClient ?? createHarborQueryClient());

  return (
    <QueryClientProvider client={client}>
      <TransitionProvider
        surface="space"
        exitDurationMs={transitionMs}
        enterDurationMs={transitionMs === 0 ? 0 : undefined}
      >
        <BrowserRouter><SpaceWorkspace /></BrowserRouter>
      </TransitionProvider>
    </QueryClientProvider>
  );
}
