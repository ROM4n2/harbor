import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SpaceApp } from '@/apps/SpaceApp';

const ready = {
  round: 1,
  stars: 0,
  phase: 'ready',
  serverTime: '2026-12-20T04:00:00Z',
  mine: '',
  other: '',
  album: [],
};
const traveling = {
  ...ready,
  clue: '七层叠起，藏一城暮色。',
  phase: 'traveling',
  mine: 'moon',
  other: 'flower',
  departedAt: '2026-12-20T03:59:00Z',
  returnsAt: '2026-12-20T04:00:30Z',
};
function mount(
  state: object,
  reduced = false,
  status = 200,
  result: object = { ...ready, phase: 'waiting', mine: 'fish' },
) {
  history.replaceState(null, '', '/game');
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: reduced && media.includes('reduced-motion'),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const frame = vi.fn(() => 72);
  const cancel = vi.fn();
  vi.stubGlobal('requestAnimationFrame', frame);
  vi.stubGlobal('cancelAnimationFrame', cancel);
  const post = vi.fn();
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/auth/me'))
      return Response.json({ user: { id: '1', username: 'a', role: 'owner' } });
    if (url === '/api/v1/game') {
      if (init?.method === 'POST') {
        post(JSON.parse(String(init.body)));
        return Response.json(result);
      }
      return Response.json(state, { status });
    }
    throw new Error(url);
  });
  vi.stubGlobal('fetch', fetch);
  const view = render(<SpaceApp transitionMs={0} />);
  return { ...view, post, frame, cancel };
}
afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});
it('lets a signed-in player preview a light before sending one move', async () => {
  const { post } = mount(ready);
  fireEvent.click(await screen.findByRole('button', { name: /锦鲤灯/ }));
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /点亮锦鲤灯/ }));
  await screen.findByText(/等另一盏灯/);
  expect(post.mock.calls).toEqual([[{ round: 1, action: 'light', light: 'fish' }]]);
  expect(screen.queryByRole('button', { name: /点亮锦鲤灯/ })).toBeNull();
});
it('previews three illustrated lights and folds the paper scenery without sending a game move', async () => {
  const { post } = mount(ready, true);
  const choices = await screen.findByRole('group', { name: '选灯预览' });
  const art = choices.querySelectorAll('img');
  expect(art).toHaveLength(3);
  expect(new Set([...art].map((item) => item.src)).size).toBe(3);
  fireEvent.click(screen.getByRole('button', { name: '合起纸景' }));
  fireEvent.click(screen.getByRole('button', { name: '展开纸景' }));
  expect(post).not.toHaveBeenCalled();
});
it('uses server time after reload and cancels animation on exit', async () => {
  const { unmount, frame, cancel } = mount(traveling);
  await screen.findByText('00:30');
  await waitFor(() => expect(frame).toHaveBeenCalled());
  unmount();
  expect(cancel).toHaveBeenCalledWith(72);
});
it('does not run the trip animation for reduced motion', async () => {
  const { frame } = mount(traveling, true);
  await screen.findByText('00:30');
  expect(frame).not.toHaveBeenCalled();
});
it('sends a shared riddle step from the visible paper landmark', async () => {
  const { post } = mount(traveling, true);
  await screen.findByText(/七层叠起/);
  fireEvent.click(screen.getByRole('button', { name: '大雁塔' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith({ action: 'seek', step: 0, spot: 'tower', round: 1 }),
  );
});
it('opens the shared three-star postcard with server-supplied copy and resets to the next trip', async () => {
  const { post } = mount(
    { ...traveling, phase: 'returned', stars: 3, serverTime: traveling.returnsAt },
    true,
    200,
    {
      ...ready,
      serverTime: traveling.returnsAt,
      round: 2,
      album: [
        {
          first_light: 'flower',
          second_light: 'moon',
          collected_at: traveling.returnsAt,
          copies: 1,
          best: 3,
          title: '私密信笺',
          body: '仅登录后可见的正文。',
        },
      ],
    },
  );
  fireEvent.click(await screen.findByText('拆信入册'));
  await screen.findByText('三星');
  expect(post.mock.calls).toEqual([[{ action: 'collect', round: 1 }]]);
  const dialog = screen.getByRole('dialog');
  expect(dialog.textContent).toContain('私密信笺');
  expect(dialog.textContent).toContain('仅登录后可见的正文。');
  const img = screen.getByRole('img', { name: '私密信笺' }) as HTMLImageElement;
  expect(img.tagName).toBe('IMG');
  expect(img.getAttribute('src')).toBe('/api/v1/game/assets/scent');
  expect(dialog.querySelectorAll('article img')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: '关闭图鉴' }));
  await screen.findByText(/第 2 程/);
});
it('falls back to generic postcard copy when private stories are absent', async () => {
  mount(
    {
      ...ready,
      round: 2,
      album: [
        {
          first_light: 'flower',
          second_light: 'moon',
          collected_at: traveling.returnsAt,
          copies: 1,
          best: 2,
        },
      ],
    },
    true,
  );
  fireEvent.click(await screen.findByRole('button', { name: /图鉴 1\/6/ }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('牡丹月白');
  const img = screen.getByRole('img', { name: '牡丹月白' });
  expect(img.getAttribute('src')).toBe('/api/v1/game/assets/scent');
  fireEvent.error(img);
  expect(dialog.textContent).toContain('明信片插图暂未配置');
});
it('loads the travelers standee from the authenticated endpoint and falls back on error', async () => {
  const { container } = mount(ready, true);
  await screen.findByText(/为纸兔挑一盏灯/);
  const image = container.querySelector('image[href="/api/v1/game/assets/travelers"]');
  expect(image).not.toBeNull();
  fireEvent.error(image!);
  expect(container.querySelector('image[href="/api/v1/game/assets/travelers"]')).toBeNull();
  expect(container.querySelector('g[filter="url(#cut)"]')).not.toBeNull();
});
it('never replaces invalid server data with a ready round', async () => {
  mount({ ...traveling, returnsAt: 'not a time' });
  expect((await screen.findByRole('alert')).textContent).toContain('存档格式异常');
  expect(screen.queryByText('为纸兔挑一盏灯')).toBeNull();
});
it('fails closed on a forbidden game instead of rendering a sample', async () => {
  mount({ error: { code: 'forbidden' } }, false, 403);
  expect((await screen.findByRole('alert')).textContent).toContain('无权');
  expect(screen.queryByRole('button', { name: /锦鲤灯/ })).toBeNull();
});
it('returns to login when a game session has expired', async () => {
  mount({ error: { code: 'unauthorized' } }, false, 401);
  expect(await screen.findByLabelText(/用户名/)).toBeTruthy();
  expect(screen.queryByText('长安寄灯')).toBeNull();
});
