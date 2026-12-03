import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { Button } from '@/shared/ui/button';

interface LoginPanelProps {
  busy: boolean;
  authError: string | null;
  countdownSeconds: number;
  onSubmit: (username: string, password: string) => Promise<void>;
}

function LoginDripRule() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 132 12"
      className="mt-1 h-3 w-32 text-cobalt-run"
      fill="currentColor"
    >
      <path d="M0 1.5H132V3H125C123.3 3 122.6 4.2 122.6 6.5C122.6 8.5 121.6 11 120 11C118.4 11 117.4 8.5 117.4 6.5C117.4 4.2 116.7 3 115 3H0V1.5Z" />
    </svg>
  );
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
    <div className="kiln-shelf-surface flex min-h-screen items-center justify-center px-4 py-12 text-glassy-sapphire">
      <div className="w-full max-w-md rounded-md border border-thin-flow bg-ceramic-paper p-8">
        <div className="mb-7 space-y-3">
          <div>
            <h1 className="text-balance font-display text-3xl font-bold leading-tight tracking-[-0.01em] text-cobalt-run">
              Harbor Space · 两人共创空间
            </h1>
            <LoginDripRule />
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-sm bg-drip-ghost px-2.5 py-1 font-mono text-xs font-semibold text-glassy-sapphire">
            <Lock className="h-3.5 w-3.5 text-cobalt-run" />
            <span>白名单私有入口</span>
          </div>
          <p className="text-sm leading-relaxed text-kiln-slate">
            仅限管理员预先配置的白名单账号访问，本工作台不对外开放公开入口。
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium text-glassy-sapphire">用户名</span>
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
            <span className="font-medium text-glassy-sapphire">密码</span>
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
              className="rounded-md border border-oxide-border bg-oxide-alert-bg px-4 py-3 text-sm font-medium text-oxide-alert"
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
