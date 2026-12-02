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

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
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
