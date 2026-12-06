import { useRef, useState } from 'react';
import { Eye, EyeOff, Pencil, Trash2 } from 'lucide-react';
import type { ArtworkItem, ArtworkUpdatePayload, ArtworkVisibility } from '@/shared/types/content';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';

interface ArtworkEditorCardProps {
  artwork: ArtworkItem;
  busy: boolean;
  onUpdate: (id: string, patch: ArtworkUpdatePayload) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onPreview: (artwork: ArtworkItem) => void;
}

export function ArtworkEditorCard({
  artwork,
  busy,
  onUpdate,
  onDelete,
  onPreview,
}: ArtworkEditorCardProps) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(artwork.title);
  const [category, setCategory] = useState(artwork.category);
  const [yearText, setYearText] = useState(String(artwork.year));
  const [sortOrderText, setSortOrderText] = useState(String(artwork.sortOrder ?? 0));
  const [description, setDescription] = useState(artwork.description);
  const [tagsText, setTagsText] = useState(artwork.tags.join(', '));
  const [editError, setEditError] = useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const cancelDeleteRef = useRef<HTMLButtonElement | null>(null);

  const nextVisibility: ArtworkVisibility = artwork.visibility === 'public' ? 'private' : 'public';
  const toggleActionLabel = artwork.visibility === 'public' ? '转为私密' : '转为公开';

  const syncFieldsFromArtwork = () => {
    setTitle(artwork.title);
    setCategory(artwork.category);
    setYearText(String(artwork.year));
    setSortOrderText(String(artwork.sortOrder ?? 0));
    setDescription(artwork.description);
    setTagsText(artwork.tags.join(', '));
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setEditError('请填写作品标题');
      return;
    }

    const trimmedYear = yearText.trim();
    const parsedYear = Number(trimmedYear);
    if (!trimmedYear || !Number.isInteger(parsedYear) || parsedYear < 1900 || parsedYear > 2100) {
      setEditError('创作年份需为 1900–2100 之间的整数');
      return;
    }

    const trimmedSortOrder = sortOrderText.trim();
    const parsedSortOrder = trimmedSortOrder === '' ? 0 : Number(trimmedSortOrder);
    if (!Number.isInteger(parsedSortOrder)) {
      setEditError('展墙排序权重需为整数');
      return;
    }

    setEditError(null);
    try {
      await onUpdate(artwork.id, {
        title: trimmedTitle,
        category: category.trim(),
        year: parsedYear,
        sort_order: parsedSortOrder,
        description: description.trim(),
        tags: tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      setEditing(false);
    } catch {
      // Error surfaced by parent studioError alert; keep editor open for retry.
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(artwork.id);
      setDeleteConfirmOpen(false);
    } catch {
      // Error surfaced by parent studioError alert; close modal so alert is immediately visible.
      setDeleteConfirmOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <article className="flex flex-col rounded-none border border-neutral-300 bg-pure-mat transition-colors duration-150 hover:border-ink-black">
      <button
        type="button"
        onClick={() => onPreview(artwork)}
        className="block border-b border-neutral-200 bg-pure-mat p-3 text-left"
      >
        <div className="aspect-[4/3] overflow-hidden border border-neutral-200 bg-neutral-100">
          <img
            src={artwork.thumbUrl ?? artwork.coverUrl}
            alt={artwork.title}
            className="h-full w-full object-cover transition-transform duration-300 ease-[var(--ease-kiln)] hover:scale-[1.015]"
          />
        </div>
      </button>

      <div className="flex flex-1 flex-col justify-between space-y-3 p-4">
        {editing ? (
          <div className="space-y-2.5">
            {editError && (
              <p
                role="alert"
                className="rounded-none border border-oxide-border bg-oxide-alert-bg px-2.5 py-1.5 text-xs font-medium text-oxide-alert"
              >
                {editError}
              </p>
            )}
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-label={`编辑标题 ${artwork.title}`}
              className="kiln-input py-1.5 text-sm"
            />
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label={`编辑分类 ${artwork.title}`}
              className="kiln-input py-1.5 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-[11px] font-medium text-neutral-700">
                <span>创作年份</span>
                <input
                  type="number"
                  min={1900}
                  max={2100}
                  step={1}
                  value={yearText}
                  onChange={(e) => setYearText(e.target.value)}
                  aria-label={`编辑年份 ${artwork.title}`}
                  className="kiln-input py-1.5 font-mono text-xs"
                />
              </label>
              <label className="space-y-1 text-[11px] font-medium text-neutral-700">
                <span>展墙排序权重</span>
                <input
                  type="number"
                  step={1}
                  value={sortOrderText}
                  onChange={(e) => setSortOrderText(e.target.value)}
                  aria-label={`编辑排序权重 ${artwork.title}`}
                  placeholder="越大越靠前"
                  className="kiln-input py-1.5 font-mono text-xs"
                />
              </label>
            </div>
            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              aria-label={`编辑标签 ${artwork.title}`}
              className="kiln-input py-1.5 text-sm"
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              aria-label={`编辑说明 ${artwork.title}`}
              className="kiln-input py-1.5 text-sm"
            />
            <div className="flex gap-2 pt-1">
              <Button size="sm" disabled={busy} onClick={() => void handleSaveEdit()}>
                保存修改
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  syncFieldsFromArtwork();
                  setEditing(false);
                }}
              >
                取消
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <h3 className="text-base font-semibold leading-snug text-ink-black">
              {artwork.title}
            </h3>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-medium text-neutral-600">
                {artwork.category} · {artwork.year} · 权重 {artwork.sortOrder ?? 0}
              </span>
              <span
                className={
                  artwork.visibility === 'public'
                    ? 'inline-flex items-center gap-1 rounded-none border border-cobalt-run bg-drip-ghost px-2 py-0.5 font-mono text-xs font-semibold text-glassy-sapphire'
                    : 'inline-flex items-center gap-1 rounded-none border border-neutral-300 bg-neutral-100 px-2 py-0.5 font-mono text-xs font-medium text-neutral-700'
                }
              >
                {artwork.visibility === 'public' ? (
                  <>
                    <Eye className="h-3 w-3 text-cobalt-run" /> 公开到 art.
                  </>
                ) : (
                  <>
                    <EyeOff className="h-3 w-3" /> 仅两人私密
                  </>
                )}
              </span>
            </div>
            <p className="line-clamp-2 text-sm leading-relaxed text-neutral-600">
              {artwork.description}
            </p>
            {artwork.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {artwork.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-none border border-neutral-300 bg-neutral-50 px-2 py-0.5 font-mono text-xs text-neutral-600"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-neutral-200 pt-3">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            aria-label={`${toggleActionLabel} ${artwork.title}`}
            onClick={() => void onUpdate(artwork.id, { visibility: nextVisibility }).catch(() => {})}
          >
            {toggleActionLabel}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            aria-label={`编辑 ${artwork.title}`}
            onClick={() => {
              syncFieldsFromArtwork();
              setEditing((prev) => !prev);
            }}
          >
            <Pencil className="h-3 w-3" /> 编辑
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={busy}
            aria-label={`删除 ${artwork.title}`}
            onClick={() => setDeleteConfirmOpen(true)}
            className="ml-auto"
          >
            <Trash2 className="h-3 w-3" /> 删除
          </Button>
        </div>
      </div>

      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent
          layout="modal"
          tone="cobalt"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelDeleteRef.current?.focus();
          }}
          className="max-w-md border-ink-black bg-pure-mat text-ink-black"
        >
          <DialogHeader className="border-b border-neutral-200 pb-3">
            <div className="space-y-1">
              <p className="font-mono text-[11px] font-semibold tracking-[0.08em] text-oxide-alert uppercase">
                HARBOR SPACE · DELETE CONFIRM
              </p>
              <DialogTitle className="text-xl text-ink-black">确认删除作品？</DialogTitle>
            </div>
          </DialogHeader>

          <DialogDescription className="mt-3 text-sm leading-relaxed text-neutral-700">
            即将永久删除作品《<span className="font-semibold text-ink-black">{artwork.title}</span>
            》及其关联媒体文件。该操作不可恢复，删除行为将同步记入审计日志。
          </DialogDescription>

          <div className="mt-5 flex items-center justify-end gap-2 border-t border-neutral-200 pt-4">
            <Button
              ref={cancelDeleteRef}
              variant="outline"
              size="sm"
              disabled={deleting}
              onClick={() => setDeleteConfirmOpen(false)}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={busy || deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {deleting ? '删除中…' : '确认删除'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </article>
  );
}
