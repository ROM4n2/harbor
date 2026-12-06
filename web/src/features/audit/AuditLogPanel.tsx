import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronLeft, ChevronRight, RefreshCw, ShieldCheck } from 'lucide-react';
import { HarborApiError, fetchAuditLogs } from '@/shared/api/harborApi';
import { Button } from '@/shared/ui/button';

const PAGE_SIZE = 50;

function formatIpHash(hash: string): string {
  const trimmed = (hash ?? '').trim();
  if (!trimmed) return '—';
  if (trimmed.length <= 12) return trimmed;
  return `${trimmed.slice(0, 8)}…${trimmed.slice(-4)}`;
}

export function AuditLogPanel() {
  const [offset, setOffset] = useState(0);
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});

  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ['audit-logs', PAGE_SIZE, offset],
    queryFn: ({ signal }) => fetchAuditLogs(PAGE_SIZE, offset, signal),
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const effectiveLimit = data?.limit ?? PAGE_SIZE;
  const effectiveOffset = data?.offset ?? offset;
  const hasPrev = effectiveOffset > 0;
  const hasNext = effectiveOffset + effectiveLimit < total;
  const currentPage = Math.floor(effectiveOffset / effectiveLimit) + 1;
  const totalPages = Math.max(1, Math.ceil(total / effectiveLimit));

  const errorMessage = error
    ? error instanceof HarborApiError
      ? error.message
      : '加载审计日志失败'
    : null;

  const toggleRow = (id: number) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handlePrevPage = () => {
    if (!hasPrev) return;
    setExpandedIds({});
    setOffset((prev) => Math.max(0, prev - effectiveLimit));
  };

  const handleNextPage = () => {
    if (!hasNext) return;
    setExpandedIds({});
    setOffset((prev) => prev + effectiveLimit);
  };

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
        <>
          <div className="overflow-x-auto border border-neutral-300 bg-pure-mat">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-ink-black bg-neutral-100 font-mono text-xs font-semibold tracking-[0.06em] text-cobalt-run">
                  <th className="w-8 px-2 py-2.5" aria-label="展开详情" />
                  <th className="px-3 py-2.5">时间</th>
                  <th className="px-3 py-2.5">操作者</th>
                  <th className="px-3 py-2.5">动作</th>
                  <th className="px-3 py-2.5">目标</th>
                  <th className="px-3 py-2.5">IP 哈希</th>
                  <th className="px-3 py-2.5">结果</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {items.map((log) => {
                  const isExpanded = Boolean(expandedIds[log.id]);
                  return (
                    <Fragment key={log.id}>
                      <tr
                        onClick={() => toggleRow(log.id)}
                        data-audit-row={log.id}
                        className="cursor-pointer text-ink-black transition-colors duration-150 hover:bg-neutral-50"
                      >
                        <td className="px-2 py-2.5">
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            aria-label={isExpanded ? `收起审计详情 #${log.id}` : `展开审计详情 #${log.id}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleRow(log.id);
                            }}
                            className="inline-flex items-center justify-center rounded-none border border-transparent p-0.5 text-neutral-600 hover:border-neutral-300 hover:text-ink-black"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </td>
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
                        <td
                          title={log.ip_hash || undefined}
                          className="px-3 py-2.5 font-mono text-xs text-neutral-600"
                        >
                          {formatIpHash(log.ip_hash)}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs font-medium">
                          {log.result}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr data-audit-detail-row={log.id} className="bg-neutral-50">
                          <td colSpan={7} className="px-4 py-3">
                            <div className="space-y-2 border border-neutral-200 bg-pure-mat p-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-2 font-mono text-[11px] text-neutral-600">
                                <span>DETAIL JSON · #{log.id}</span>
                                <span className="truncate">IP HASH: {log.ip_hash || '—'}</span>
                              </div>
                              <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-ink-black">
                                {JSON.stringify(log.detail ?? {}, null, 2)}
                              </pre>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-300 pt-3">
            <span className="font-mono text-xs text-neutral-600">
              第 {currentPage} / {totalPages} 页 · 显示 {effectiveOffset + 1}–
              {Math.min(effectiveOffset + items.length, total)} / {total}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!hasPrev || isFetching}
                onClick={handlePrevPage}
              >
                <ChevronLeft className="h-3.5 w-3.5" /> 上一页
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!hasNext || isFetching}
                onClick={handleNextPage}
              >
                下一页 <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
