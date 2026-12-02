import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Lock, LogOut, Shield, Sparkles } from 'lucide-react';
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
} from '../api/harborApi';
import { ArtworkEditorCard } from '../components/ArtworkEditorCard';
import { ArtworkLightbox } from '../components/ArtworkLightbox';
import { AuditLogPanel } from '../components/AuditLogPanel';
import { UploadDropzone } from '../components/UploadDropzone';
import type {
  ArtworkCounts,
  ArtworkItem,
  ArtworkUpdatePayload,
  ArtworkVisibility,
  HarborUser,
  UploadLimits,
} from '../types/content';

type ActiveTab = 'studio' | 'audit';
type VisibilityFilter = 'all' | ArtworkVisibility;

export function SpaceApp() {
  const [user, setUser] = useState<HarborUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState(0);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  const [limits, setLimits] = useState<UploadLimits | null>(null);
  const [artworks, setArtworks] = useState<ArtworkItem[]>([]);
  const [counts, setCounts] = useState<ArtworkCounts>({ public: 0, private: 0, total: 0 });
  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>('all');
  const [activeTab, setActiveTab] = useState<ActiveTab>('studio');

  // 3-step publish state
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('视觉探索');
  const [year, setYear] = useState(String(new Date().getUTCFullYear()));
  const [tagsText, setTagsText] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<ArtworkVisibility>('private');
  const [publishBusy, setPublishBusy] = useState(false);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [studioNotice, setStudioNotice] = useState<string | null>(null);
  const [cardBusy, setCardBusy] = useState(false);
  const [selectedArtwork, setSelectedArtwork] = useState<ArtworkItem | null>(null);

  const countingDown = countdownSeconds > 0;
  useEffect(() => {
    if (!countingDown) return;
    const timer = window.setInterval(() => {
      setCountdownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countingDown]);

  const loadWorkspaceData = useCallback(async (signal?: AbortSignal) => {
    const [fetchedLimits, fetchedArtworks] = await Promise.all([
      fetchMetaLimits(signal),
      fetchSpaceArtworks(undefined, signal),
    ]);
    if (signal?.aborted) return;
    setLimits(fetchedLimits);
    setArtworks(fetchedArtworks.items);
    setCounts(fetchedArtworks.counts);
    setStudioError(null);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchMe(controller.signal)
      .then(async (me) => {
        if (controller.signal.aborted) return;
        setUser(me);
        if (!me) return;
        try {
          await loadWorkspaceData(controller.signal);
        } catch (workspaceErr) {
          if (controller.signal.aborted) return;
          setStudioError(
            workspaceErr instanceof HarborApiError ? workspaceErr.message : '加载工作台数据失败',
          );
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setAuthError(err instanceof HarborApiError ? err.message : '会话状态检查失败');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setAuthChecking(false);
        }
      });
    return () => controller.abort();
  }, [loadWorkspaceData]);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthError(null);
    setStudioError(null);
    setLoginBusy(true);
    try {
      const signedIn = await login(username.trim(), password);
      setUser(signedIn);
      setPassword('');
      setCountdownSeconds(0);
      try {
        await loadWorkspaceData();
      } catch (workspaceErr) {
        setStudioError(
          workspaceErr instanceof HarborApiError ? workspaceErr.message : '加载工作台数据失败',
        );
      }
    } catch (err) {
      if (err instanceof HarborApiError) {
        if (err.status === 429 && err.retryAfterSeconds) {
          setCountdownSeconds(err.retryAfterSeconds);
        }
        setAuthError(err.message);
      } else {
        setAuthError('登录请求异常，请稍后重试');
      }
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async (allDevices: boolean) => {
    setStudioError(null);
    setAuthError(null);
    setStudioNotice(null);
    try {
      if (allDevices) {
        await logoutAll();
      } else {
        await logout();
      }
      setUser(null);
      setArtworks([]);
      setCounts({ public: 0, private: 0, total: 0 });
      setActiveTab('studio');
    } catch (err) {
      if (err instanceof HarborApiError && err.status === 401) {
        setUser(null);
        setArtworks([]);
        setCounts({ public: 0, private: 0, total: 0 });
        setActiveTab('studio');
        return;
      }
      setStudioError(err instanceof HarborApiError ? err.message : '退出登录失败');
    }
  };

  const handlePublish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStudioError(null);
    setStudioNotice(null);

    if (!file) {
      setStudioError('请先选择需要上传的图片文件');
      return;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setStudioError('请填写作品标题');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', cleanTitle);
    formData.append('category', category.trim());
    formData.append('year', year.trim());
    formData.append('description', description.trim());
    formData.append('tags', tagsText.trim());
    formData.append('visibility', visibility);

    setPublishBusy(true);
    try {
      const created = await createArtwork(formData);
      const refreshed = await fetchSpaceArtworks();
      setArtworks(refreshed.items);
      setCounts(refreshed.counts);
      setFile(null);
      setTitle('');
      setDescription('');
      setTagsText('');
      setStudioNotice(
        created.visibility === 'public'
          ? '已发布并同步到公开作品集 art.'
          : '已保存至两人私密草稿区',
      );
    } catch (err) {
      setStudioError(err instanceof HarborApiError ? err.message : '作品发布失败，请稍后重试');
    } finally {
      setPublishBusy(false);
    }
  };

  const handleUpdateArtwork = async (id: string, patch: ArtworkUpdatePayload) => {
    setCardBusy(true);
    setStudioError(null);
    try {
      await updateArtwork(id, patch);
      const refreshed = await fetchSpaceArtworks();
      setCounts(refreshed.counts);
      setArtworks(refreshed.items);
    } catch (err) {
      setStudioError(err instanceof HarborApiError ? err.message : '更新作品失败');
      throw err;
    } finally {
      setCardBusy(false);
    }
  };

  const handleDeleteArtwork = async (id: string) => {
    setCardBusy(true);
    setStudioError(null);
    try {
      await deleteArtwork(id);
      const refreshed = await fetchSpaceArtworks();
      setArtworks(refreshed.items);
      setCounts(refreshed.counts);
    } catch (err) {
      setStudioError(err instanceof HarborApiError ? err.message : '删除作品失败');
    } finally {
      setCardBusy(false);
    }
  };

  if (authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 text-sm text-stone-600">
        正在校验会话状态…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 px-4 py-12 text-stone-900">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
          <div className="mb-6 space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
              <Lock className="h-3.5 w-3.5" /> 白名单私有入口
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-stone-900">
              Harbor Space · 两人共创空间
            </h1>
            <p className="text-sm text-stone-600">
              仅限管理员预先配置的白名单账号访问，站点不对外开放账号申请。
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium text-stone-800">用户名</span>
              <input
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-amber-600"
              />
            </label>

            <label className="block space-y-1.5 text-sm">
              <span className="font-medium text-stone-800">密码</span>
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-amber-600"
              />
            </label>

            {authError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
              >
                {countdownSeconds > 0
                  ? `尝试过于频繁，请 ${countdownSeconds} 秒后再试`
                  : authError}
              </div>
            )}

            <button
              type="submit"
              disabled={loginBusy || countdownSeconds > 0}
              className="w-full rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-stone-800 disabled:opacity-50"
            >
              {loginBusy ? '正在登录…' : '登录工作台'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const visibleArtworks =
    visibilityFilter === 'all'
      ? artworks
      : artworks.filter((item) => item.visibility === visibilityFilter);

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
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
            <button
              type="button"
              onClick={() => setActiveTab('studio')}
              className={
                activeTab === 'studio'
                  ? 'rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white'
                  : 'rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700'
              }
            >
              创作与管理
            </button>
            {user.role === 'owner' && (
              <button
                type="button"
                onClick={() => setActiveTab('audit')}
                className={
                  activeTab === 'audit'
                    ? 'inline-flex items-center gap-1 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white'
                    : 'inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700'
                }
              >
                <Shield className="h-3.5 w-3.5" /> 审计日志
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleLogout(false)}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700 hover:border-stone-500"
            >
              <LogOut className="h-3.5 w-3.5" /> 退出登录
            </button>
            <button
              type="button"
              onClick={() => void handleLogout(true)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-600 hover:border-stone-500"
            >
              全端下线
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-6 py-8">
        {studioError && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {studioError}
          </p>
        )}
        {studioNotice && (
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {studioNotice}
          </p>
        )}

        {activeTab === 'audit' && user.role === 'owner' ? (
          <AuditLogPanel />
        ) : (
          <>
            <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
              <h2 className="mb-4 text-lg font-semibold text-stone-900">三步上传与分区发布</h2>
              <form onSubmit={handlePublish} className="space-y-6">
                <div>
                  <p className="mb-2 text-xs font-semibold tracking-wide text-amber-800">
                    第一步 · 选择设计图片
                  </p>
                  <UploadDropzone
                    limits={limits}
                    file={file}
                    onFileSelected={setFile}
                    onValidationError={setStudioError}
                  />
                </div>

                <div>
                  <p className="mb-3 text-xs font-semibold tracking-wide text-amber-800">
                    第二步 · 填写作品信息
                  </p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="space-y-1 text-sm">
                      <span className="font-medium text-stone-800">作品标题</span>
                      <input
                        type="text"
                        required
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="例如：灯塔品牌视觉初稿"
                        className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
                      />
                    </label>
                    <label className="space-y-1 text-sm">
                      <span className="font-medium text-stone-800">作品分类</span>
                      <input
                        type="text"
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        placeholder="品牌视觉 / 交互界面 / 插画探索"
                        className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
                      />
                    </label>
                    <label className="space-y-1 text-sm">
                      <span className="font-medium text-stone-800">创作年份</span>
                      <input
                        type="number"
                        value={year}
                        onChange={(e) => setYear(e.target.value)}
                        className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
                      />
                    </label>
                    <label className="space-y-1 text-sm">
                      <span className="font-medium text-stone-800">标签（逗号分隔）</span>
                      <input
                        type="text"
                        value={tagsText}
                        onChange={(e) => setTagsText(e.target.value)}
                        placeholder="视觉规范, 草图"
                        className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
                      />
                    </label>
                    <label className="space-y-1 text-sm sm:col-span-2">
                      <span className="font-medium text-stone-800">创作说明</span>
                      <textarea
                        rows={3}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="记录灵感来源、配色思路或迭代备注"
                        className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-3">
                  <p className="text-xs font-semibold tracking-wide text-amber-800">
                    第三步 · 选择可见性与发布
                  </p>
                  <div className="flex flex-wrap gap-4">
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-300 px-4 py-2.5 text-sm">
                      <input
                        type="radio"
                        name="visibility"
                        value="private"
                        checked={visibility === 'private'}
                        onChange={() => setVisibility('private')}
                      />
                      <span>仅两人私密可见</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-300 px-4 py-2.5 text-sm">
                      <input
                        type="radio"
                        name="visibility"
                        value="public"
                        checked={visibility === 'public'}
                        onChange={() => setVisibility('public')}
                      />
                      <span>公开到 art.</span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={publishBusy}
                    className="rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-stone-800 disabled:opacity-50"
                  >
                    {publishBusy ? '正在转码并发布…' : '发布作品'}
                  </button>
                </div>
              </form>
            </section>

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
                      onUpdate={handleUpdateArtwork}
                      onDelete={handleDeleteArtwork}
                      onPreview={setSelectedArtwork}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <ArtworkLightbox artwork={selectedArtwork} onClose={() => setSelectedArtwork(null)} />
    </div>
  );
}
