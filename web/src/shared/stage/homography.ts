export type Point2D = readonly [number, number];
export type QuadCorners = readonly [Point2D, Point2D, Point2D, Point2D];

export interface RectSize {
  width: number;
  height: number;
}

const EPSILON = 1e-10;

function solveLinearSystem8x8(matrix: number[][], rhs: number[]): number[] | null {
  const n = 8;
  const aug = matrix.map((row, i) => [...row, rhs[i]]);

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxAbs = Math.abs(aug[col][col]);
    for (let row = col + 1; row < n; row += 1) {
      const val = Math.abs(aug[row][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = row;
      }
    }

    if (maxAbs < EPSILON || !Number.isFinite(maxAbs)) {
      return null;
    }

    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }

    const pivot = aug[col][col];
    for (let j = col; j <= n; j += 1) {
      aug[col][j] /= pivot;
    }

    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = aug[row][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j += 1) {
        aug[row][j] -= factor * aug[col][j];
      }
    }
  }

  const solution = aug.map((row) => row[n]);
  if (solution.some((v) => !Number.isFinite(v))) {
    return null;
  }
  return solution;
}

function triangleArea2(a: Point2D, b: Point2D, c: Point2D): number {
  return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
}

function isDegenerateQuad(corners: QuadCorners): boolean {
  const [p0, p1, p2, p3] = corners;
  if (
    triangleArea2(p0, p1, p2) < 1e-4 ||
    triangleArea2(p1, p2, p3) < 1e-4 ||
    triangleArea2(p2, p3, p0) < 1e-4 ||
    triangleArea2(p3, p0, p1) < 1e-4
  ) {
    return true;
  }
  return false;
}

/**
 * Computes a CSS `matrix3d(...)` transform mapping the 4 corners of an element
 * of size `{ width, height }` positioned at `(0, 0)` with `transform-origin: 0 0`
 * onto arbitrary 2D destination corners `[topLeft, topRight, bottomRight, bottomLeft]`.
 */
export function computeHomographyMatrix3d(
  srcRect: RectSize,
  dst4Corners: QuadCorners,
): string | null {
  const { width, height } = srcRect;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  if (isDegenerateQuad(dst4Corners)) {
    return null;
  }

  const srcPoints: QuadCorners = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];

  const a: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i += 1) {
    const [x, y] = srcPoints[i];
    const [u, v] = dst4Corners[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }

  const h = solveLinearSystem8x8(a, b);
  if (!h) {
    return null;
  }

  const [h11, h12, h13, h21, h22, h23, h31, h32] = h;
  // CSS matrix3d uses column-major 4x4 layout:
  // [h11, h21, 0, h31,  h12, h22, 0, h32,  0, 0, 1, 0,  h13, h23, 0, 1]
  const cols = [
    h11,
    h21,
    0,
    h31,
    h12,
    h22,
    0,
    h32,
    0,
    0,
    1,
    0,
    h13,
    h23,
    0,
    1,
  ];

  if (cols.some((v) => !Number.isFinite(v))) {
    return null;
  }

  const formatted = cols.map((v) => (Math.abs(v) < 1e-12 ? '0' : Number(v.toFixed(10)).toString()));
  return `matrix3d(${formatted.join(', ')})`;
}

export function denormalizeCorners(
  corners: QuadCorners,
  width: number,
  height: number,
): QuadCorners {
  return [
    [corners[0][0] * width, corners[0][1] * height],
    [corners[1][0] * width, corners[1][1] * height],
    [corners[2][0] * width, corners[2][1] * height],
    [corners[3][0] * width, corners[3][1] * height],
  ];
}

export function cornersToSvgPoints(
  corners: QuadCorners,
  width: number,
  height: number,
): string {
  return corners.map(([nx, ny]) => `${(nx * width).toFixed(2)},${(ny * height).toFixed(2)}`).join(' ');
}

export function parseMatrix3d(cssTransform: string): number[] | null {
  const match = cssTransform.trim().match(/^matrix3d\((.+)\)$/);
  if (!match) return null;
  const values = match[1].split(',').map((token) => Number(token.trim()));
  if (values.length !== 16 || values.some((v) => !Number.isFinite(v))) {
    return null;
  }
  return values;
}

export function projectPointWithMatrix3d(
  m: readonly number[],
  x: number,
  y: number,
): Point2D {
  // Column-major 4x4 multiplication by [x, y, 0, 1]^T
  const px = m[0] * x + m[4] * y + m[12];
  const py = m[1] * x + m[5] * y + m[13];
  const pw = m[3] * x + m[7] * y + m[15];
  return [px / pw, py / pw];
}
