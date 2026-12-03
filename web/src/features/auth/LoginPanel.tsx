import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { Button } from '@/shared/ui/button';

interface LoginPanelProps {
  busy: boolean;
  authError: string | null;
  countdownSeconds: number;
  onSubmit: (username: string, password: string) => Promise<void>;
}

export function LoginPanel({
  busy,
  authError,
  countdownSeconds,
  onSubmit,
}: LoginPanelProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await onSubmit(username.trim(), password);
    setPassword('');
  };

  return (
    <div
      style={{
        backgroundImage: 'url(/plates/space-desktop.webp)',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
      className="relative flex min-h-screen items-center justify-center bg-concrete-base px-4 py-12 text-ink-black"
    >
      <div aria-hidden="true" className="absolute inset-0 bg-ink-black/48" />

      <div className="relative z-10 w-full max-w-md rounded-none border border-ink-black bg-pure-mat p-8">
        <div className="mb-7 space-y-3 border-b border-ash pb-5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-2xl font-bold tracking-[-0.02em] text-ink-black uppercase">
              HARBOR · SPACE.
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-none border border-ink-black bg-ink-black px-2.5 py-1 font-mono text-[11px] font-semibold text-pure-mat">
              <Lock className="h-3 w-3" />
              <span>白名单私有入口</span>
            </span>
          </div>
          <h1 className="font-sans text-lg font-semibold text-ink-black">
            Harbor Space · 两人共创策展桌面
          </h1>
          <p className="text-sm leading-relaxed text-neutral-600">
            仅限管理员预先配置的白名单账号访问，本工作台不对外开放公开入口。
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium text-ink-black">用户名</span>
            <input
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="kiln-input"
            />
          </label>

          <label className="block space-y-1.5 text-sm">
            <span className="font-medium text-ink-black">密码</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="kiln-input"
            />
          </label>

          {authError && (
            <div
              role="alert"
              className="rounded-none border border-oxide-border bg-oxide-alert-bg px-4 py-3 text-sm font-medium text-oxide-alert"
            >
              {countdownSeconds > 0 ? (
                <span className="font-mono">
                  尝试过于频繁，请 {countdownSeconds} 秒后再试
                </span>
              ) : (
                authError
              )}
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            disabled={busy || countdownSeconds > 0}
            className="w-full"
          >
            {busy ? '正在登录…' : '登录工作台'}
          </Button>
        </form>
      </div>
    </div>
  );
}
