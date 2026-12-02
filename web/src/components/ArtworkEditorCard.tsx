import { useState } from 'react';
import { Eye, EyeOff, Pencil, Trash2 } from 'lucide-react';
import type { ArtworkItem, ArtworkUpdatePayload, ArtworkVisibility } from '../types/content';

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
    <article className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
      <button
        type="button"
        onClick={() => onPreview(artwork)}
        className="block aspect-[4/3] w-full overflow-hidden bg-stone-100 text-left"
      >
        <img
          src={artwork.thumbUrl ?? artwork.coverUrl}
          alt={artwork.title}
          className="h-full w-full object-cover transition hover:scale-[1.02]"
        />
      </button>

      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-amber-700">
            {artwork.category} · {artwork.year}
          </span>
          <span
            className={
              artwork.visibility === 'public'
                ? 'inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700'
                : 'inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700'
            }
          >
            {artwork.visibility === 'public' ? (
              <>
                <Eye className="h-3 w-3" /> 公开到 art.
              </>
            ) : (
              <>
                <EyeOff className="h-3 w-3" /> 仅两人私密
              </>
            )}
          </span>
        </div>

        {editing ? (
          <div className="space-y-2.5">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-label={`编辑标题 ${artwork.title}`}
              className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
            />
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label={`编辑分类 ${artwork.title}`}
              className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
            />
            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              aria-label={`编辑标签 ${artwork.title}`}
              className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              aria-label={`编辑说明 ${artwork.title}`}
              className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveEdit}
                className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
              >
                保存修改
              </button>
              <button
                type="button"
                onClick={() => {
                  syncFieldsFromArtwork();
                  setEditing(false);
                }}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs text-stone-700"
              >
                取消
              </button>
            </div>
          </div>
        ) : (
          <>
            <h3 className="text-base font-semibold text-stone-900">{artwork.title}</h3>
            <p className="line-clamp-2 text-sm text-stone-600">{artwork.description}</p>
            {artwork.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {artwork.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs text-stone-600"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
          <button
            type="button"
            disabled={busy}
            aria-label={`${toggleActionLabel} ${artwork.title}`}
            onClick={() => void onUpdate(artwork.id, { visibility: nextVisibility }).catch(() => {})}
            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:border-stone-500 disabled:opacity-50"
          >
            {toggleActionLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            aria-label={`编辑 ${artwork.title}`}
            onClick={() => {
              syncFieldsFromArtwork();
              setEditing((prev) => !prev);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-700 hover:border-stone-500 disabled:opacity-50"
          >
            <Pencil className="h-3 w-3" /> 编辑
          </button>
          <button
            type="button"
            disabled={busy}
            aria-label={`删除 ${artwork.title}`}
            onClick={() => onDelete(artwork.id)}
            className="ml-auto inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
          >
            <Trash2 className="h-3 w-3" /> 删除
          </button>
        </div>
      </div>
    </article>
  );
}
