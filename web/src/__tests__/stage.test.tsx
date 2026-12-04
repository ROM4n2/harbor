import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HarborTopBar } from '@/shared/stage/HarborTopBar';
import {
  ViewportStage,
  computeCoverTransform,
  isDebugOverlayEnabled,
} from '@/shared/stage/ViewportStage';
import { geometryManifest } from '@/shared/stage/geometry';
import {
  computeHomographyMatrix3d,
  parseMatrix3d,
  projectPointWithMatrix3d,
  type QuadCorners,
} from '@/shared/stage/homography';
import {
  IDENTITY_AFFINE,
  IDENTITY_MATRIX_3D,
  computeCameraOriginPercent,
  computeFlipStartTransform,
  computeTargetFrameRect,
  quadCenter,
  quadToBoundingRect,
} from '@/features/artworks/focusOrigin';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('M1 Homography & ViewportStage Contract', () => {
  it('maps all 4 source rectangle corners to arbitrary perspective destination quads within 1e-5 px', () => {
    const src = { width: 400, height: 600 };
    const dst: QuadCorners = [
      [638.46, 132.1],
      [802.21, 164.35],
      [802.21, 385.54],
      [638.46, 373.25],
    ];

    const css = computeHomographyMatrix3d(src, dst);
    expect(css).not.toBeNull();
    expect(css!.startsWith('matrix3d(')).toBe(true);
    expect(css).not.toContain('NaN');
    expect(css).not.toContain('Infinity');

    const matrix = parseMatrix3d(css!);
    expect(matrix).toHaveLength(16);

    const srcCorners: QuadCorners = [
      [0, 0],
      [src.width, 0],
      [src.width, src.height],
      [0, src.height],
    ];

    srcCorners.forEach(([sx, sy], idx) => {
      const [px, py] = projectPointWithMatrix3d(matrix!, sx, sy);
      expect(Math.abs(px - dst[idx][0])).toBeLessThan(1e-5);
      expect(Math.abs(py - dst[idx][1])).toBeLessThan(1e-5);
    });
  });

  it('returns null for zero-size source rect or collinear/degenerate destination quads', () => {
    expect(
      computeHomographyMatrix3d({ width: 0, height: 100 }, [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100],
      ]),
    ).toBeNull();

    // All 4 points collinear on y = 50
    expect(
      computeHomographyMatrix3d({ width: 200, height: 200 }, [
        [0, 50],
        [50, 50],
        [100, 50],
        [150, 50],
      ]),
    ).toBeNull();
  });

  it('computes cover transform preserving exact plate aspect ratio with zero white bleed', () => {
    const landscape = computeCoverTransform(1440, 900, 1376, 768);
    expect(landscape.renderedW).toBeGreaterThanOrEqual(1440 - 1e-6);
    expect(landscape.renderedH).toBeGreaterThanOrEqual(900 - 1e-6);
    expect(Math.abs(landscape.renderedW / landscape.renderedH - 1376 / 768)).toBeLessThan(1e-6);
    expect(landscape.offsetX).toBeLessThanOrEqual(0);
    expect(landscape.offsetY).toBeLessThanOrEqual(0);

    const portrait = computeCoverTransform(375, 812, 768, 1376);
    expect(portrait.renderedW).toBeGreaterThanOrEqual(375 - 1e-6);
    expect(portrait.renderedH).toBeGreaterThanOrEqual(812 - 1e-6);
    expect(Math.abs(portrait.renderedW / portrait.renderedH - 768 / 1376)).toBeLessThan(1e-6);
  });

  it('renders debug 4-corner wireframes only when debug is enabled and parses ?debug=1', () => {
    expect(isDebugOverlayEnabled('?debug=1')).toBe(true);
    expect(isDebugOverlayEnabled('?foo=bar&debug=1')).toBe(true);
    expect(isDebugOverlayEnabled('?debug=0')).toBe(false);
    expect(isDebugOverlayEnabled('')).toBe(false);

    const plate = geometryManifest.plates['home-desktop'];
    const debugQuads = [
      { id: 'berth_01', corners: plate.hotspots.berth_01_upper_screen.corners },
    ];

    const { rerender, container } = render(
      <ViewportStage
        plateSrc={`/${plate.file}`}
        plateWidth={plate.width}
        plateHeight={plate.height}
        plateAlt="Harbor terminal"
        debug={false}
        debugQuads={debugQuads}
      />,
    );
    expect(container.querySelector('[data-debug-wireframe="true"]')).toBeNull();

    rerender(
      <ViewportStage
        plateSrc={`/${plate.file}`}
        plateWidth={plate.width}
        plateHeight={plate.height}
        plateAlt="Harbor terminal"
        debug={true}
        debugQuads={debugQuads}
      />,
    );
    expect(container.querySelector('[data-debug-wireframe="true"]')).not.toBeNull();
    expect(container.querySelector('polygon[data-debug-quad="berth_01"]')).not.toBeNull();
  });

  it('disables ViewportStage parallax transforms when prefers-reduced-motion: reduce matches', () => {
    const plate = geometryManifest.plates['home-desktop'];
    const mockMatchMedia = (reduced: boolean) =>
      vi.fn((query: string) => ({
        matches:
          query === '(pointer: fine)'
            ? true
            : query === '(prefers-reduced-motion: reduce)'
              ? reduced
              : false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));

    vi.stubGlobal('matchMedia', mockMatchMedia(false));
    const { container, unmount } = render(
      <ViewportStage
        plateSrc={`/${plate.file}`}
        plateWidth={plate.width}
        plateHeight={plate.height}
        plateAlt="Harbor terminal"
        parallax={true}
      />,
    );

    const outer = container.firstElementChild as HTMLDivElement;
    vi.spyOn(outer, 'getBoundingClientRect').mockReturnValue({
      width: 1440,
      height: 900,
      top: 0,
      left: 0,
      right: 1440,
      bottom: 900,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
    fireEvent.pointerMove(outer, { clientX: 100, clientY: 100 });
    const planeActive = container.querySelector('[data-stage-plane="true"]') as HTMLDivElement;
    expect(planeActive.style.transform).toContain('translate3d(');
    unmount();

    vi.stubGlobal('matchMedia', mockMatchMedia(true));
    const reducedRender = render(
      <ViewportStage
        plateSrc={`/${plate.file}`}
        plateWidth={plate.width}
        plateHeight={plate.height}
        plateAlt="Harbor terminal"
        parallax={true}
      />,
    );
    const reducedOuter = reducedRender.container.firstElementChild as HTMLDivElement;
    vi.spyOn(reducedOuter, 'getBoundingClientRect').mockReturnValue({
      width: 1440,
      height: 900,
      top: 0,
      left: 0,
      right: 1440,
      bottom: 900,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
    fireEvent.pointerMove(reducedOuter, { clientX: 100, clientY: 100 });
    const planeReduced = reducedRender.container.querySelector(
      '[data-stage-plane="true"]',
    ) as HTMLDivElement;
    expect(planeReduced.style.transform).toBe('');
  });

  it('enforces HarborTopBar default SPACE. isolation and renders low-key SPACE. only when opted in', () => {
    const { container, rerender } = render(
      <MemoryRouter>
        <HarborTopBar coordinate="31°N / BERTH 01 · TOWER DECK" activeRoute="cv" />
      </MemoryRouter>,
    );

    expect(container.querySelectorAll('a[href*="space."]').length).toBe(0);
    expect(screen.getByText('HARBOR')).toBeTruthy();

    rerender(
      <MemoryRouter>
        <HarborTopBar
          coordinate="31°N / BERTH 01—02"
          activeRoute="home"
          showSpaceLink={true}
        />
      </MemoryRouter>,
    );
    const spaceLink = container.querySelector('a[href*="space."]');
    expect(spaceLink).not.toBeNull();
    expect(spaceLink?.textContent).toContain('SPACE.');
  });

  it('computes exact matrix3d perspective FLIP & affine mobile FLIP transforms for museum focus', () => {
    const targetDesktop = computeTargetFrameRect(1440, 900, 4 / 3, false);
    const wallQuad: QuadCorners = [
      [140, 190],
      [450, 328],
      [450, 628],
      [140, 715],
    ];
    const flip3d = computeFlipStartTransform(targetDesktop, {
      rect: quadToBoundingRect(wallQuad),
      quadCorners: wallQuad,
      center: quadCenter(wallQuad),
      source: 'wall-slot',
    });
    expect(flip3d.usesMatrix3d).toBe(true);
    expect(flip3d.start.startsWith('matrix3d(')).toBe(true);
    expect(flip3d.settled).toBe(IDENTITY_MATRIX_3D);

    // Verify all 4 target corners map right onto the exact wall perspective quad
    const m = parseMatrix3d(flip3d.start)!;
    const srcCorners: QuadCorners = [
      [0, 0],
      [targetDesktop.width, 0],
      [targetDesktop.width, targetDesktop.height],
      [0, targetDesktop.height],
    ];
    srcCorners.forEach(([sx, sy], idx) => {
      const [px, py] = projectPointWithMatrix3d(m, sx, sy);
      expect(Math.abs(px + targetDesktop.left - wallQuad[idx][0])).toBeLessThan(1e-4);
      expect(Math.abs(py + targetDesktop.top - wallQuad[idx][1])).toBeLessThan(1e-4);
    });

    const targetMobile = computeTargetFrameRect(375, 812, 4 / 3, true);
    const flipFlat = computeFlipStartTransform(targetMobile, {
      rect: { left: 26, top: 210, width: 323, height: 260 },
      center: [187.5, 340],
      source: 'mobile-wall',
    });
    expect(flipFlat.usesMatrix3d).toBe(false);
    expect(flipFlat.start).toContain('translate3d(');
    expect(flipFlat.settled).toBe(IDENTITY_AFFINE);

    expect(
      computeCameraOriginPercent([360, 450], { left: 0, top: 0, width: 1440, height: 900 }),
    ).toBe('25.00% 50.00%');
  });
});
