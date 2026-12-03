import { useEffect, useId, useState, type ChangeEvent, type DragEvent } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { validateUploadFile } from '@/shared/api/harborApi';
import type { UploadLimits } from '@/shared/types/content';

interface UploadDropzoneProps {
  limits: UploadLimits | null;
  file: File | null;
  onFileSelected: (file: File | null) => void;
  onValidationError: (message: string | null) => void;
}

export function UploadDropzone({
  limits,
  file,
  onFileSelected,
  onValidationError,
}: UploadDropzoneProps) {
  const inputId = useId();
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== 'function') {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    };
  }, [file]);

  const acceptFile = (candidate: File | undefined) => {
    if (!candidate) return;
    if (!limits) {
      onValidationError('正在加载上传限制配置，请稍候再试');
      return;
    }
    const err = validateUploadFile(candidate, limits);
    if (err) {
      onFileSelected(null);
      onValidationError(err);
      return;
    }
    onValidationError(null);
    onFileSelected(candidate);
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    acceptFile(event.target.files?.[0]);
    event.target.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    acceptFile(event.dataTransfer.files?.[0]);
  };

  const sizeLabel = !limits
    ? '...'
    : limits.max_upload_bytes >= 1024 * 1024
      ? `${(limits.max_upload_bytes / (1024 * 1024)).toFixed(0)} MB`
      : `${Math.max(1, Math.round(limits.max_upload_bytes / 1024))} KB`;
  const acceptAttr = limits
    ? [...limits.allowed_extensions, ...limits.allowed_mime_types].join(',')
    : '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={
        isDragging
          ? 'rounded-md border-[1.5px] border-dashed border-cobalt-run bg-drip-ghost/70 p-6 transition-colors duration-150'
          : 'rounded-md border-[1.5px] border-dashed border-kiln-slate bg-ceramic-paper p-6 transition-colors duration-150 hover:border-cobalt-run'
      }
    >
      <div className="flex flex-col items-center justify-center gap-3 text-center">
        <ImagePlus className="h-7 w-7 text-cobalt-run" />
        <div className="space-y-1.5">
          <div>
            <label
              htmlFor={inputId}
              className="cursor-pointer font-semibold text-cobalt-run underline decoration-cobalt-run/70 underline-offset-4 hover:text-glassy-sapphire"
            >
              选择图片文件
            </label>
            <span className="text-sm text-glassy-sapphire"> 或直接拖拽到此处</span>
          </div>
          <p className="font-mono text-xs text-kiln-slate">
            单张上限 {sizeLabel} · 支持 PNG / JPG / WebP（后端自动转 WebP 与缩略图）
          </p>
        </div>

        <input
          id={inputId}
          aria-label="选择图片文件"
          type="file"
          accept={acceptAttr}
          onChange={handleInputChange}
          className="sr-only"
        />

        {file && (
          <div className="mt-2 flex w-full max-w-md items-center justify-between gap-3 rounded-md border border-thin-flow bg-ceramic-paper p-3 text-left">
            <div className="flex items-center gap-3 overflow-hidden">
              {previewUrl && (
                <img
                  src={previewUrl}
                  alt={file.name}
                  className="h-12 w-12 shrink-0 rounded-sm border border-ash object-cover"
                />
              )}
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-glassy-sapphire">{file.name}</p>
                <p className="font-mono text-xs text-kiln-slate">
                  {(file.size / 1024).toFixed(1)} KB
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onFileSelected(null);
                onValidationError(null);
              }}
              aria-label="移除已选图片"
              className="rounded-sm border border-transparent p-1.5 text-kiln-slate transition-colors duration-150 hover:border-ash hover:bg-shelf hover:text-glassy-sapphire"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
