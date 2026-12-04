import { useQuery } from '@tanstack/react-query';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { HarborApiError, fetchAuditLogs } from '@/shared/api/harborApi';
import { Button } from '@/shared/ui/button';

export function AuditLogPanel() {
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['audit-logs', 50, 0],
    queryFn: ({ signal }) => fetchAuditLogs(50, 0, signal),
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const errorMessage = error
    ? error instanceof HarborApiError
      ? error.message
      : '加载审计日志失败'
    : null;

  return (
    <section className="space-y-4 text-ink-black">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-300 pb-3.5">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-cobalt-run" />
          <h2 className="font-display text-2xl font-bold leading-snug text-ink-black">
            安全审计日志（共 <span className="font-mono text-cobalt-run">{total}</span> 条）
          </h2>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          <RefreshCw className="h-3.5 w-3.5" /> 刷新
        </Button>
      </div>

      {errorMessage && (
        <p
          role="alert"
          className="rounded-none border border-oxide-border bg-oxide-alert-bg px-4 py-3 text-sm font-medium text-oxide-alert"
        >
          {errorMessage}
        </p>
      )}

      {isPending ? (
        <p className="font-mono text-xs tracking-[0.06em] text-neutral-600">正在加载审计记录…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-neutral-600">暂无审计记录。</p>
      ) : (
        <div className="overflow-x-auto border border-neutral-300 bg-pure-mat">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-ink-black bg-neutral-100 font-mono text-xs font-semibold tracking-[0.06em] text-cobalt-run">
                <th className="px-3 py-2.5">时间</th>
                <th className="px-3 py-2.5">操作者</th>
                <th className="px-3 py-2.5">动作</th>
                <th className="px-3 py-2.5">目标</th>
                <th className="px-3 py-2.5">结果</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {items.map((log) => (
                <tr
                  key={log.id}
                  className="text-ink-black transition-colors duration-150 hover:bg-neutral-50"
                >
                  <td className="px-3 py-2.5 font-mono text-xs text-neutral-600">
                    {log.created_at}
                  </td>
                  <td className="px-3 py-2.5 font-medium">
                    {log.actor_username || 'anonymous'}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-cobalt-run">
                    {log.action}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-neutral-600">
                    {log.target_type}:{log.target_id}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs font-medium">
                    {log.result}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
