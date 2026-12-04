import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HarborTopBar } from '@/shared/stage/HarborTopBar';
import {
  TransitionLink,
  TransitionProvider,
} from '@/shared/stage/TransitionContext';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubReducedMotion(reduced: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? reduced : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

describe('M1 Spatial Transition Engine & Living Chrome Contract', () => {
  it('bypasses curtain interception for modifier clicks (ctrl/meta/shift/alt/middle-click) and target=_blank', () => {
    stubReducedMotion(false);
    const externalSpy = vi.fn();

    render(
      <MemoryRouter>
        <TransitionProvider surface="apex" onNavigateExternal={externalSpy}>
          <TransitionLink href="https://art.xn--my-qc1d4t.world" targetSurface="art">
            前往 ART.
          </TransitionLink>
          <TransitionLink href="https://art.xn--my-qc1d4t.world" targetSurface="art" target="_blank">
            新标签 ART.
          </TransitionLink>
        </TransitionProvider>
      </MemoryRouter>,
    );

    const link = screen.getByRole('link', { name: '前往 ART.' });
    const blankLink = screen.getByRole('link', { name: '新标签 ART.' });

    for (const init of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ]) {
      const evt = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
      link.dispatchEvent(evt);
      expect(evt.defaultPrevented).toBe(false);
    }

    const blankEvt = new MouseEvent('click', { bubbles: true, cancelable: true });
    blankLink.dispatchEvent(blankEvt);
    expect(blankEvt.defaultPrevented).toBe(false);
    expect(externalSpy).not.toHaveBeenCalled();
  });

  it('guards rapid double clicks and cancels active exit navigation timer on bfcache pageshow', () => {
    vi.useFakeTimers();
    stubReducedMotion(false);
    const externalSpy = vi.fn();

    const { container } = render(
      <MemoryRouter>
        <TransitionProvider
          surface="apex"
          onNavigateExternal={externalSpy}
          exitDurationMs={460}
          enterDurationMs={560}
        >
          <TransitionLink href="https://art.xn--my-qc1d4t.world" targetSurface="art">
            前往 ART.
          </TransitionLink>
        </TransitionProvider>
      </MemoryRouter>,
    );

    act(() => {
      vi.advanceTimersByTime(600);
    });

    const link = screen.getByRole('link', { name: '前往 ART.' });
    // Two synchronous clicks in same batch must only arm one exit transition
    fireEvent.click(link);
    fireEvent.click(link);
    expect(
      container.querySelector('[data-transition-curtain="true"]')?.getAttribute('data-phase'),
    ).toBe('exiting');

    // bfcache pageshow during exiting cancels the pending navigation timer cleanly
    act(() => {
      const evt = new Event('pageshow') as PageTransitionEvent;
      Object.defineProperty(evt, 'persisted', { value: true });
      window.dispatchEvent(evt);
    });
    expect(container.querySelector('[data-transition-curtain="true"]')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(externalSpy).not.toHaveBeenCalled();

    // Subsequent click after reset works cleanly and fires exactly once
    fireEvent.click(link);
    fireEvent.click(link);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(externalSpy).toHaveBeenCalledTimes(1);
    expect(externalSpy).toHaveBeenCalledWith('https://art.xn--my-qc1d4t.world');
  });

  it('navigates immediately without exit delay under prefers-reduced-motion: reduce', () => {
    stubReducedMotion(true);
    render(
      <MemoryRouter initialEntries={['/']}>
        <TransitionProvider surface="apex" exitDurationMs={460} enterDurationMs={560}>
          <Routes>
            <Route
              path="/"
              element={
                <TransitionLink to="/cv" targetSurface="cv">
                  进入塔楼
                </TransitionLink>
              }
            />
            <Route path="/cv" element={<div>CV_ARRIVED</div>} />
          </Routes>
        </TransitionProvider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('link', { name: '进入塔楼' }));
    expect(screen.getByText('CV_ARRIVED')).toBeTruthy();
  });

  it('plays destination-matched gate curtain before internal navigation and resets cleanly on bfcache pageshow', () => {
    vi.useFakeTimers();
    stubReducedMotion(false);

    const { container } = render(
      <MemoryRouter initialEntries={['/']}>
        <TransitionProvider surface="apex" exitDurationMs={460} enterDurationMs={560}>
          <Routes>
            <Route
              path="/"
              element={
                <TransitionLink to="/cv" targetSurface="cv">
                  进入塔楼
                </TransitionLink>
              }
            />
            <Route path="/cv" element={<div>CV_ARRIVED</div>} />
          </Routes>
        </TransitionProvider>
      </MemoryRouter>,
    );

    // Finish initial arrival curtain
    act(() => {
      vi.advanceTimersByTime(600);
    });

    fireEvent.click(screen.getByRole('link', { name: '进入塔楼' }));
    const curtain = container.querySelector('[data-transition-curtain="true"]');
    expect(curtain?.getAttribute('data-phase')).toBe('exiting');
    expect(curtain?.textContent).toContain('BERTH 01');
    expect(screen.queryByText('CV_ARRIVED')).toBeNull();

    // After 460ms exit curtain completes, route switches and arrival curtain starts
    act(() => {
      vi.advanceTimersByTime(470);
    });
    expect(screen.getByText('CV_ARRIVED')).toBeTruthy();
    expect(
      container.querySelector('[data-transition-curtain="true"]')?.getAttribute('data-phase'),
    ).toBe('entering');

    // Simulate bfcache back-navigation pageshow event clearing active curtain cleanly
    act(() => {
      const evt = new Event('pageshow') as PageTransitionEvent;
      Object.defineProperty(evt, 'persisted', { value: true });
      window.dispatchEvent(evt);
    });
    expect(container.querySelector('[data-transition-curtain="true"]')).toBeNull();
  });

  it('keeps art. transition curtain and neutral HarborTopBar 100% free of blue classes and ticks live telemetry clock', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T09:10:11'));
    stubReducedMotion(false);
    const externalSpy = vi.fn();

    const { container, unmount } = render(
      <MemoryRouter>
        <TransitionProvider
          surface="art"
          onNavigateExternal={externalSpy}
          exitDurationMs={460}
          enterDurationMs={560}
        >
          <HarborTopBar activeRoute="art" tone="neutral" showSpaceLink={false} />
        </TransitionProvider>
      </MemoryRouter>,
    );

    expect(container.querySelectorAll('a[href*="space."]').length).toBe(0);
    expect(container.innerHTML).not.toMatch(/cobalt-run|glassy-sapphire|drip-ghost|thin-flow|kiln-slate/);

    const clock = container.querySelector('[data-live-clock="true"]');
    expect(clock?.textContent).toBe('09:10:11');

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(clock?.textContent).toBe('09:10:12');

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
