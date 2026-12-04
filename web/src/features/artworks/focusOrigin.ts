import type { QuadCorners } from '@/shared/stage/homography';

export interface FocusRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Computes the centered 0-degree archival matboard target rect in viewport coordinates,
 * leaving clean margins for the minimalist top controls and bottom wall plaque.
 */
export function computeTargetFrameRect(
  viewportW: number,
  viewportH: number,
  aspectRatio: number,
  isCompact: boolean,
): FocusRect {
  const safeW = Math.max(320, viewportW);
  const safeH = Math.max(400, viewportH);
  const safeRatio =
    Number.isFinite(aspectRatio) && aspectRatio > 0.25 && aspectRatio < 4 ? aspectRatio : 4 / 3;

  const topReserve = isCompact ? 68 : 76;
  const bottomReserve = isCompact ? 132 : 136;
  const sideMargin = isCompact ? Math.round(safeW * 0.04) : Math.max(76, Math.round(safeW * 0.08));

  const maxW = Math.max(200, safeW - sideMargin * 2);
  const maxH = Math.max(200, safeH - topReserve - bottomReserve);

  let width = maxW;
  let height = width / safeRatio;
  if (height > maxH) {
    height = maxH;
    width = height * safeRatio;
  }

  const left = (safeW - width) / 2;
  const top = topReserve + (maxH - height) / 2;
  return { left, top, width, height };
}

export function computeCameraOriginPercent(
  center: [number, number],
  stageRect: FocusRect,
): string {
  if (stageRect.width <= 0 || stageRect.height <= 0) {
    return '50% 50%';
  }
  const px = Math.min(100, Math.max(0, ((center[0] - stageRect.left) / stageRect.width) * 100));
  const py = Math.min(100, Math.max(0, ((center[1] - stageRect.top) / stageRect.height) * 100));
  return `${px.toFixed(2)}% ${py.toFixed(2)}%`;
}

export function quadCenter(corners: QuadCorners): [number, number] {
  const sumX = corners.reduce((acc, [x]) => acc + x, 0);
  const sumY = corners.reduce((acc, [, y]) => acc + y, 0);
  return [sumX / corners.length, sumY / corners.length];
}
