import { computeHomographyMatrix3d, type QuadCorners } from '@/shared/stage/homography';

export interface FocusRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ArtworkFocusOrigin {
  rect: FocusRect;
  /** Viewport-space perspective quad [TL, TR, BR, BL] for desktop matrix3d wall slots. */
  quadCorners?: QuadCorners;
  /** Viewport-space center [cx, cy] used as desktop gallery dolly transform-origin. */
  center: [number, number];
  /** Optional natural width/height ratio captured synchronously from already-loaded wall img. */
  aspectRatio?: number;
  source: 'wall-slot' | 'mobile-wall' | 'archive-card';
}

export const IDENTITY_MATRIX_3D =
  'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)';
export const IDENTITY_AFFINE = 'translate3d(0px, 0px, 0px) scale(1, 1)';

/**
 * Computes the centered 0-degree archival matboard target rect in viewport coordinates,
 * leaving clean margins for the minimalist top controls and delayed bottom wall plaque.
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

/**
 * Computes the starting (or reverse-exit) CSS transform mapping the fixed 0-deg target frame
 * back onto the exact clicked artwork bounds.
 *
 * - For desktop perspective wall slots (`quadCorners`), returns a `matrix3d(...)` homography
 *   so CSS Transforms Level 2 smoothly unwarps perspective -> flat 0-deg (and back on exit).
 * - For 0-deg flat surfaces (mobile concrete wall / archive cards), returns a pure GPU
 *   `translate3d(...) scale(...)` affine FLIP transform.
 */
export function computeFlipStartTransform(
  targetRect: FocusRect,
  origin: ArtworkFocusOrigin | null | undefined,
): { start: string; settled: string; usesMatrix3d: boolean } {
  if (!origin || targetRect.width <= 0 || targetRect.height <= 0) {
    return {
      start: 'translate3d(0px, 12px, 0px) scale(0.94, 0.94)',
      settled: IDENTITY_AFFINE,
      usesMatrix3d: false,
    };
  }

  if (origin.quadCorners) {
    const [tl, tr, br, bl] = origin.quadCorners;
    const relativeCorners: QuadCorners = [
      [tl[0] - targetRect.left, tl[1] - targetRect.top],
      [tr[0] - targetRect.left, tr[1] - targetRect.top],
      [br[0] - targetRect.left, br[1] - targetRect.top],
      [bl[0] - targetRect.left, bl[1] - targetRect.top],
    ];
    const matrix = computeHomographyMatrix3d(
      { width: targetRect.width, height: targetRect.height },
      relativeCorners,
    );
    if (matrix) {
      return {
        start: matrix,
        settled: IDENTITY_MATRIX_3D,
        usesMatrix3d: true,
      };
    }
  }

  const dx = origin.rect.left - targetRect.left;
  const dy = origin.rect.top - targetRect.top;
  const sx = Math.max(0.05, origin.rect.width / targetRect.width);
  const sy = Math.max(0.05, origin.rect.height / targetRect.height);

  return {
    start: `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0px) scale(${sx.toFixed(5)}, ${sy.toFixed(5)})`,
    settled: IDENTITY_AFFINE,
    usesMatrix3d: false,
  };
}

export function isOriginInViewport(
  origin: ArtworkFocusOrigin | null | undefined,
  viewportW: number,
  viewportH: number,
): boolean {
  if (!origin) return false;
  const { left, top, width, height } = origin.rect;
  if (width <= 2 || height <= 2) return false;
  const right = left + width;
  const bottom = top + height;
  return right > -40 && left < viewportW + 40 && bottom > -40 && top < viewportH + 40;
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

export function quadToBoundingRect(corners: QuadCorners): FocusRect {
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    left: minX,
    top: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

export function quadCenter(corners: QuadCorners): [number, number] {
  const sumX = corners.reduce((acc, [x]) => acc + x, 0);
  const sumY = corners.reduce((acc, [, y]) => acc + y, 0);
  return [sumX / corners.length, sumY / corners.length];
}
