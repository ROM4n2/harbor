import { useState, type FormEvent } from 'react';
import { UploadDropzone } from '@/features/studio/UploadDropzone';
import type { ArtworkVisibility, UploadLimits } from '@/shared/types/content';
import { Button } from '@/shared/ui/button';

interface PublishArtworkFormProps {
  limits: UploadLimits | null;
  busy: boolean;
  onPublish: (formData: FormData) => Promise<void>;
  onValidationError: (message: string | null) => void;
}

export function PublishArtworkForm({
  limits,
  busy,
  onPublish,
  onValidationError,
}: PublishArtworkFormProps) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('视觉探索');
  const [year, setYear] = useState(String(new Date().getUTCFullYear()));
  const [tagsText, setTagsText] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<ArtworkVisibility>('private');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onValidationError(null);

    if (!file) {
      onValidationError('请先选择需要上传的图片文件');
      return;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      onValidationError('请填写作品标题');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', cleanTitle);
    formData.append('category', category.trim());
    formData.append('year', year.trim());
    formData.append('description', description.trim());
    formData.append('tags', tagsText.trim());
    formData.append('visibility', visibility);

    try {
      await onPublish(formData);
      setFile(null);
      setTitle('');
      setDescription('');
      setTagsText('');
    } catch {
      // Error surfaced by parent studioError alert; preserve inputs for retry.
    }
  };

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 className="mb-4 text-lg font-semibold text-stone-900">三步上传与分区发布</h2>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
        <div>
          <p className="mb-2 text-xs font-semibold tracking-wide text-amber-800">
            第一步 · 选择设计图片
          </p>
          <UploadDropzone
            limits={limits}
            file={file}
            onFileSelected={setFile}
            onValidationError={onValidationError}
          />
        </div>

        <div>
          <p className="mb-3 text-xs font-semibold tracking-wide text-amber-800">
            第二步 · 填写作品信息
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="font-medium text-stone-800">作品标题</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：灯塔品牌视觉初稿"
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-stone-800">作品分类</span>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="品牌视觉 / 交互界面 / 插画探索"
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-stone-800">创作年份</span>
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-stone-800">标签（逗号分隔）</span>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="视觉规范, 草图"
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-sm sm:col-span-2">
              <span className="font-medium text-stone-800">创作说明</span>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="记录灵感来源、配色思路或迭代备注"
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
              />
            </label>
          </div>
        </div>

        <div className="space-y-3">
          <p className="text-xs font-semibold tracking-wide text-amber-800">
            第三步 · 选择可见性与发布
          </p>
          <div className="flex flex-wrap gap-4">
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-300 px-4 py-2.5 text-sm">
              <input
                type="radio"
                name="visibility"
                value="private"
                checked={visibility === 'private'}
                onChange={() => setVisibility('private')}
              />
              <span>仅两人私密可见</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-300 px-4 py-2.5 text-sm">
              <input
                type="radio"
                name="visibility"
                value="public"
                checked={visibility === 'public'}
                onChange={() => setVisibility('public')}
              />
              <span>公开到 art.</span>
            </label>
          </div>

          <Button type="submit" size="lg" disabled={busy}>
            {busy ? '正在转码并发布…' : '发布作品'}
          </Button>
        </div>
      </form>
    </section>
  );
}
