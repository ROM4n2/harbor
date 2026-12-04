import { useEffect, useId, useState, type ChangeEvent, type DragEvent, type RefObject } from 'react';
import { X } from 'lucide-react';
import { validateUploadFile } from '@/shared/api/harborApi';
import { cn } from '@/shared/lib/utils';
import type { UploadLimits } from '@/shared/types/content';

interface UploadDropzoneProps {
  limits: UploadLimits | null;
  file: File | null;
  inputRef?: RefObject<HTMLInputElement | null>;
  onFileSelected: (file: File | null) => void;
  onValidationError: (message: string | null) => void;
}

export function UploadDropzone({
  limits,
  file,
  inputRef,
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
      data-upload-dropzone="true"
      data-dragging={isDragging ? 'true' : 'false'}
      onDragOver={(event) => {
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsDragging(false);
        }
      }}
      onDrop={handleDrop}
      className={
        isDragging
          ? 'relative flex h-full min-h-[340px] w-full flex-col rounded-none border border-cobalt-run bg-pure-mat p-7 transition-colors duration-200 sm:p-9'
          : 'relative flex h-full min-h-[340px] w-full flex-col rounded-none border border-neutral-300 bg-pure-mat p-7 transition-colors duration-200 hover:border-ink-black sm:p-9'
      }
    >
      {/* Precision archival matboard aperture with corner crop registration marks */}
      <div
        className={cn(
          'relative flex flex-1 flex-col items-center justify-center border p-4 transition-colors duration-200',
          isDragging ? 'border-cobalt-run bg-drip-ghost/35' : 'border-neutral-300 bg-[#FAFAFA]',
        )}
      >
        {/* 4 corner crop registration ticks locking inward in cobalt on drag */}
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute -top-4 left-0 h-3 w-px transition-[transform,background-color] duration-200 ease-[var(--ease-cinema)]',
            isDragging ? 'translate-y-1.5 bg-cobalt-run' : 'bg-neutral-500',
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute top-0 -left-4 h-px w-3 transition-[transform,background-color] duration-200 ease-[var(--ease-cinema)]',
            isDragging ? 'translate-x-1.5 bg-cobalt-run' : 'bg-neutral-500',
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute -top-4 right-0 h-3 w-px transition-[transform,background-color] duration-200 ease-[var(--ease-cinema)]',
            isDragging ? 'translate-y-1.5 bg-cobalt-run' : 'bg-neutral-500',
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute top-0 -right-4 h-px w-3 transition-[transform,background-color] duration-200 ease-[var(--ease-cinema)]',
            isDragging ? '-translate-x-1.5 bg-cobalt-run' : 'bg-neutral-500',
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute -bottom-4 left-0 h-3 w-px transition-[transform,background-color] duration-200 ease-[var(--ease-cinema)]',
            isDragging ? '-translate-y-1.5 bg-cobalt-run' : 'bg-neutral-500',
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute bottom-0 -left-4 h-px w-3 transition-[transform,background-color] duration-200 ease-[var(--ease-cinema)]',
            isDragging ? 'translate-x-1.5 bg-cobalt-run' : 'bg-neutral-500',
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute -bottom-4 right-0 h-3 w-px transition-[transform,background-color] duration-200 ease-[var(--ease-cinema)]',
            isDragging ? '-translate-y-1.5 bg-cobalt-run' : 'bg-neutral-500',
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute -right-4 bottom-0 h-px w-3 transition-[transform,background-color] duration-200 ease-[var(--ease-cinema)]',
            isDragging ? '-translate-x-1.5 bg-cobalt-run' : 'bg-neutral-500',
          )}
        />

        <input
          ref={inputRef}
          id={inputId}
          aria-label="选择图片文件"
          type="file"
          accept={acceptAttr}
          onChange={handleInputChange}
          className="sr-only"
        />

        {file ? (
          <div className="relative flex h-full w-full flex-col items-center justify-center gap-2">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={file.name}
                className="max-h-full max-w-full object-contain"
              />
            ) : (
              <p className="font-mono text-xs text-ink-black">{file.name}</p>
            )}

            <div className="absolute right-1 bottom-1 left-1 flex items-center justify-between gap-2 border border-neutral-300 bg-pure-mat/95 px-2.5 py-1.5">
              <div className="min-w-0">
                <p className="truncate font-sans text-xs font-medium text-ink-black">{file.name}</p>
                <p className="font-mono text-[10px] text-neutral-500">
                  {(file.size / 1024).toFixed(1)} KB · WEBP PIPELINE READY
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onFileSelected(null);
                  onValidationError(null);
                }}
                aria-label="移除已选图片"
                className="rounded-none border border-neutral-300 bg-pure-mat p-1 text-neutral-600 transition-colors duration-150 hover:border-ink-black hover:text-ink-black"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <label
            htmlFor={inputId}
            className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2 text-center select-none"
          >
            <span className="font-sans text-lg font-normal tracking-[0.04em] text-neutral-500 transition-colors duration-150 hover:text-ink-black">
              + 拖入新作至此
            </span>
            <span className="font-mono text-[10px] tracking-[0.06em] text-neutral-400">
              PNG / JPG / WEBP · MAX {sizeLabel}
            </span>
          </label>
        )}
      </div>
    </div>
  );
}
