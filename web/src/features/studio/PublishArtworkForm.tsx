import { useRef, useState, type FormEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { UploadDropzone } from '@/features/studio/UploadDropzone';
import { cn } from '@/shared/lib/utils';
import type { ArtworkVisibility, UploadLimits } from '@/shared/types/content';

interface PublishArtworkFormProps {
  limits: UploadLimits | null;
  busy: boolean;
  onPublish: (formData: FormData) => Promise<void>;
  onValidationError: (message: string | null) => void;
  className?: string;
}

export function PublishArtworkForm({
  limits,
  busy,
  onPublish,
  onValidationError,
  className,
}: PublishArtworkFormProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [metaDrawerOpen, setMetaDrawerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('视觉探索');
  const [year, setYear] = useState(String(new Date().getUTCFullYear()));
  const [sortOrder, setSortOrder] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<ArtworkVisibility>('public');

  const handleFileSelected = (nextFile: File | null) => {
    setFile(nextFile);
    if (nextFile) {
      setMetaDrawerOpen(true);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onValidationError(null);

    if (!file) {
      onValidationError('请先选择需要上传的图片文件');
      return;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setMetaDrawerOpen(true);
      onValidationError('请填写作品标题');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', cleanTitle);
    formData.append('category', category.trim());
    formData.append('year', year.trim());
    const trimmedSortOrder = sortOrder.trim();
    if (trimmedSortOrder !== '') {
      const parsedSort = Number(trimmedSortOrder);
      if (!Number.isInteger(parsedSort)) {
        setMetaDrawerOpen(true);
        onValidationError('展墙排序权重需为整数');
        return;
      }
      formData.append('sort_order', String(parsedSort));
    }
    formData.append('description', description.trim());
    formData.append('tags', tagsText.trim());
    formData.append('visibility', visibility);

    try {
      await onPublish(formData);
      setFile(null);
      setTitle('');
      setSortOrder('');
      setDescription('');
      setTagsText('');
      setMetaDrawerOpen(false);
    } catch {
      // Error surfaced by parent studioError alert; preserve inputs and open sheet for retry.
      setMetaDrawerOpen(true);
    }
  };

  const step3Ready = Boolean(file && title.trim());

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className={cn('flex h-full w-full flex-col justify-between gap-2', className)}
    >
      {/* Matboard Dropzone + Slide-up Step 02 Chinese Metadata Entry Sheet */}
      <div className="relative flex min-h-[340px] flex-1 flex-col overflow-hidden">
        <div className="flex flex-1">
          <UploadDropzone
            limits={limits}
            file={file}
            inputRef={fileInputRef}
            onFileSelected={handleFileSelected}
            onValidationError={onValidationError}
          />
        </div>

        {metaDrawerOpen && (
          <div
            data-step02-sheet="true"
            className="harbor-sheet-enter absolute inset-x-0 bottom-0 z-20 max-h-[86%] overflow-y-auto rounded-none border-t border-ink-black bg-pure-mat/98 p-4 text-ink-black"
          >
            <div className="mb-3 flex items-center justify-between border-b border-neutral-200 pb-2">
              <span className="font-mono text-xs font-semibold tracking-[0.06em] text-ink-black">
                02 · 填写作品信息与可见性
              </span>
              <button
                type="button"
                onClick={() => setMetaDrawerOpen(false)}
                aria-label="收起作品信息面板"
                className="inline-flex items-center gap-1 rounded-none border border-neutral-300 px-2 py-0.5 font-mono text-[11px] text-neutral-600 hover:border-ink-black hover:text-ink-black"
              >
                <span>收起</span>
                <ChevronDown className="h-3 w-3" />
              </button>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-ink-black">作品标题</span>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如：回声场 No.05"
                  className="kiln-input py-1.5 text-xs"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-ink-black">作品分类</span>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="视觉 / 装置 / 插画"
                  className="kiln-input py-1.5 text-xs"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-ink-black">创作年份</span>
                <input
                  type="number"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="kiln-input py-1.5 font-mono text-xs"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-ink-black">展墙排序权重（可选）</span>
                <input
                  type="number"
                  step={1}
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value)}
                  placeholder="默认 0，越大越靠前"
                  className="kiln-input py-1.5 font-mono text-xs"
                />
              </label>

              <label className="space-y-1 text-xs sm:col-span-2">
                <span className="font-medium text-ink-black">标签（逗号分隔）</span>
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="色彩, 展陈"
                  className="kiln-input py-1.5 text-xs"
                />
              </label>

              <label className="space-y-1 text-xs sm:col-span-2">
                <span className="font-medium text-ink-black">创作说明</span>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="记录材质、光影思路或创作备注"
                  className="kiln-input py-1.5 text-xs"
                />
              </label>
            </div>

            <div className="mt-3 flex flex-wrap gap-2 border-t border-neutral-200 pt-2.5">
              <label
                className={cn(
                  'flex cursor-pointer items-center gap-1.5 rounded-none border px-2.5 py-1.5 text-xs font-medium',
                  visibility === 'public'
                    ? 'border-cobalt-run bg-drip-ghost text-glassy-sapphire'
                    : 'border-neutral-300 bg-pure-mat text-neutral-700',
                )}
              >
                <input
                  type="radio"
                  name="visibility"
                  value="public"
                  checked={visibility === 'public'}
                  onChange={() => setVisibility('public')}
                  className="accent-cobalt-run"
                />
                <span>公开到 art.</span>
              </label>

              <label
                className={cn(
                  'flex cursor-pointer items-center gap-1.5 rounded-none border px-2.5 py-1.5 text-xs font-medium',
                  visibility === 'private'
                    ? 'border-ink-black bg-neutral-100 text-ink-black'
                    : 'border-neutral-300 bg-pure-mat text-neutral-700',
                )}
              >
                <input
                  type="radio"
                  name="visibility"
                  value="private"
                  checked={visibility === 'private'}
                  onChange={() => setVisibility('private')}
                  className="accent-ink-black"
                />
                <span>仅两人私密可见</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Equal-Width Bottom Slip Bar matching space-desktop-ref.jpg: 01 选图 | 02 名称 · 分类 | 03 发布至 ART. ↗ */}
      <div
        data-three-step-bar="true"
        className="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.2fr)_minmax(0,1.45fr)] gap-1 rounded-none border border-neutral-300 bg-pure-mat p-1"
      >
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className={cn(
            'truncate rounded-none border px-2 py-2.5 text-center font-sans text-xs font-medium transition-colors duration-150 sm:text-sm',
            file
              ? 'border-ink-black bg-neutral-100 text-ink-black'
              : 'border-ink-black/75 bg-pure-mat text-ink-black hover:bg-neutral-100',
          )}
        >
          <span className="font-mono font-semibold">01</span> 选图
        </button>

        <button
          type="button"
          aria-expanded={metaDrawerOpen}
          onClick={() => setMetaDrawerOpen((prev) => !prev)}
          className={cn(
            'truncate rounded-none border px-2 py-2.5 text-center font-sans text-xs font-medium transition-colors duration-150 sm:text-sm',
            metaDrawerOpen
              ? 'border-ink-black bg-ink-black text-pure-mat'
              : 'border-ink-black/75 bg-pure-mat text-ink-black hover:bg-neutral-100',
          )}
        >
          <span className="font-mono font-semibold">02</span> 名称 · 分类
        </button>

        <button
          type="submit"
          disabled={busy}
          className={cn(
            'truncate rounded-none border border-cobalt-run bg-cobalt-run px-2.5 py-2.5 text-center font-sans text-xs font-semibold text-pure-mat transition-colors duration-150 hover:bg-glassy-sapphire disabled:opacity-50 sm:text-sm',
            step3Ready && 'ring-1 ring-cobalt-run',
          )}
        >
          {busy
            ? '转码发布中…'
            : visibility === 'public'
              ? '03 发布至 ART. ↗'
              : '03 保存私密草稿 ↗'}
        </button>
      </div>
    </form>
  );
}
