import { useState } from 'react';
import { Eye, EyeOff, Pencil, Trash2 } from 'lucide-react';
import type { ArtworkItem, ArtworkUpdatePayload, ArtworkVisibility } from '@/shared/types/content';
import { Button } from '@/shared/ui/button';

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
  const [description, setDescription] = useState(artwork.description);
  const [tagsText, setTagsText] = useState(artwork.tags.join(', '));

  const nextVisibility: ArtworkVisibility = artwork.visibility === 'public' ? 'private' : 'public';
  const toggleActionLabel = artwork.visibility === 'public' ? '转为私密' : '转为公开';

  const syncFieldsFromArtwork = () => {
    setTitle(artwork.title);
    setCategory(artwork.category);
    setDescription(artwork.description);
    setTagsText(artwork.tags.join(', '));
  };

  const handleSaveEdit = async () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) return;
    try {
      await onUpdate(artwork.id, {
        title: trimmedTitle,
        category: category.trim(),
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
                {artwork.category} · {artwork.year}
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
            onClick={() => void onDelete(artwork.id).catch(() => {})}
            className="ml-auto"
          >
            <Trash2 className="h-3 w-3" /> 删除
          </Button>
        </div>
      </div>
    </article>
  );
}
