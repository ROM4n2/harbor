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
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-amber-700" />
          <h2 className="text-lg font-semibold text-stone-900">安全审计日志（共 {total} 条）</h2>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          <RefreshCw className="h-3.5 w-3.5" /> 刷新
        </Button>
      </div>

      {errorMessage && (
        <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {errorMessage}
        </p>
      )}

      {isPending ? (
        <p className="text-sm text-stone-500">正在加载审计记录…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-stone-500">暂无审计记录。</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs text-stone-500">
                <th className="py-2 pr-4">时间</th>
                <th className="py-2 pr-4">操作者</th>
                <th className="py-2 pr-4">动作</th>
                <th className="py-2 pr-4">目标</th>
                <th className="py-2 pr-4">结果</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {items.map((log) => (
                <tr key={log.id} className="text-stone-700">
                  <td className="py-2.5 pr-4 font-mono text-xs text-stone-500">
                    {log.created_at}
                  </td>
                  <td className="py-2.5 pr-4">{log.actor_username || 'anonymous'}</td>
                  <td className="py-2.5 pr-4 font-mono text-xs">{log.action}</td>
                  <td className="py-2.5 pr-4 font-mono text-xs text-stone-500">
                    {log.target_type}:{log.target_id}
                  </td>
                  <td className="py-2.5 pr-4">{log.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
