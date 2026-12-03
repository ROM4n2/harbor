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
    <section className="space-y-6">
      <div className="border-b border-thin-flow pb-3.5">
        <h2 className="font-display text-2xl font-bold leading-snug text-cobalt-run">
          三步上传与分区发布
        </h2>
        <p className="mt-1 text-sm text-kiln-slate">
          选图后填写说明并指定可见范围，后端自动转码为 WebP 与缩略图
        </p>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
        <div className="space-y-2.5">
          <p className="flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.06em] text-glassy-sapphire">
            <span className="rounded-sm bg-drip-ghost px-1.5 py-0.5 text-cobalt-run">01</span>
            <span>选择设计图片</span>
          </p>
          <UploadDropzone
            limits={limits}
            file={file}
            onFileSelected={setFile}
            onValidationError={onValidationError}
          />
        </div>

        <div className="space-y-3 border-t border-ash pt-6">
          <p className="flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.06em] text-glassy-sapphire">
            <span className="rounded-sm bg-drip-ghost px-1.5 py-0.5 text-cobalt-run">02</span>
            <span>填写作品信息</span>
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-glassy-sapphire">作品标题</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：灯塔品牌视觉初稿"
                className="kiln-input"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-glassy-sapphire">作品分类</span>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="品牌视觉 / 交互界面 / 插画探索"
                className="kiln-input"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-glassy-sapphire">创作年份</span>
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="kiln-input font-mono"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-glassy-sapphire">标签（逗号分隔）</span>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="视觉规范, 草图"
                className="kiln-input"
              />
            </label>
            <label className="space-y-1.5 text-sm sm:col-span-2">
              <span className="font-medium text-glassy-sapphire">创作说明</span>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="记录灵感来源、配色思路或迭代备注"
                className="kiln-input"
              />
            </label>
          </div>
        </div>

        <div className="space-y-4 border-t border-ash pt-6">
          <p className="flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.06em] text-glassy-sapphire">
            <span className="rounded-sm bg-drip-ghost px-1.5 py-0.5 text-cobalt-run">03</span>
            <span>选择可见性与发布</span>
          </p>
          <div className="flex flex-wrap gap-3">
            <label
              className={
                visibility === 'private'
                  ? 'flex cursor-pointer items-center gap-2.5 rounded-md border border-cobalt-run bg-drip-ghost px-4 py-2.5 text-sm font-semibold text-glassy-sapphire transition-colors duration-150'
                  : 'flex cursor-pointer items-center gap-2.5 rounded-md border border-ash bg-shelf px-4 py-2.5 text-sm font-medium text-glassy-sapphire transition-colors duration-150 hover:border-kiln-slate'
              }
            >
              <input
                type="radio"
                name="visibility"
                value="private"
                checked={visibility === 'private'}
                onChange={() => setVisibility('private')}
                className="accent-cobalt-run"
              />
              <span>仅两人私密可见</span>
            </label>
            <label
              className={
                visibility === 'public'
                  ? 'flex cursor-pointer items-center gap-2.5 rounded-md border border-cobalt-run bg-drip-ghost px-4 py-2.5 text-sm font-semibold text-glassy-sapphire transition-colors duration-150'
                  : 'flex cursor-pointer items-center gap-2.5 rounded-md border border-ash bg-shelf px-4 py-2.5 text-sm font-medium text-glassy-sapphire transition-colors duration-150 hover:border-kiln-slate'
              }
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
          </div>

          <Button type="submit" size="lg" disabled={busy}>
            {busy ? '正在转码并发布…' : '发布作品'}
          </Button>
        </div>
      </form>
    </section>
  );
}
