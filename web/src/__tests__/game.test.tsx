import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const harborReady = {
  round: 3,
  chapter: 'harbor',
  stars: 0,
  phase: 'ready',
  serverTime: '2026-12-20T04:00:00Z',
  mine: '',
  other: '',
  album: [],
  albums: { changan: [], harbor: [], chongqing: [] },
  keepsakes: [],
  echoes: [],
};

const chongqingReady = {
  round: 5,
  chapter: 'chongqing',
  stars: 0,
  phase: 'ready',
  serverTime: '2026-12-20T04:00:00Z',
  mine: '',
  other: '',
  album: [],
  albums: { changan: [], harbor: [], chongqing: [] },
  keepsakes: [],
  echoes: [],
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

// --- Existing Changan baseline tests (legacy payload compat preserved) ---

it('lets a signed-in player preview a light before sending one move', async () => {
  const { post } = mount(ready);
  fireEvent.click(await screen.findByRole('button', { name: /锦鲤灯/ }));
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /点亮锦鲤灯/ }));
  await screen.findByText(/等另一盏灯/);
  expect(post.mock.calls).toEqual([
    [{ round: 1, chapter: 'changan', action: 'light', light: 'fish' }],
  ]);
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
    expect(post).toHaveBeenCalledWith({
      action: 'seek',
      chapter: 'changan',
      step: 0,
      spot: 'tower',
      round: 1,
    }),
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
  expect(post.mock.calls).toEqual([[{ action: 'collect', chapter: 'changan', round: 1 }]]);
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

// --- Multi-chapter, keepsakes, echoes, Passport & sound tests ---

it('switches chapters in ready phase and locks switching when a trip is active', async () => {
  const { post } = mount(ready, true, 200, harborReady);
  await screen.findByText(/为纸兔挑一盏灯/);
  fireEvent.click(screen.getByRole('button', { name: '港湾' }));
  await screen.findByText(/为纸鸥挑一盏灯/);
  expect(post).toHaveBeenCalledWith({ round: 1, chapter: 'harbor', action: 'chapter' });

  cleanup();
  mount({ ...harborReady, phase: 'waiting', mine: 'beacon' }, true);
  await screen.findByText(/等另一盏渔火/);
  const changanTab = screen.getByRole('button', { name: '长安' }) as HTMLButtonElement;
  const chongqingTab = screen.getByRole('button', { name: '山城' }) as HTMLButtonElement;
  expect(changanTab.disabled).toBe(true);
  expect(chongqingTab.disabled).toBe(true);
  expect(screen.getByText('本程结束后可切换章节')).toBeTruthy();
});

it('supports Harbor journey, landmark seek, private asset URLs and traveler fallback', async () => {
  const harborCard = {
    first_light: 'beacon',
    second_light: 'shell',
    collected_at: traveling.returnsAt,
    copies: 1,
    best: 3,
  };
  const { post, container, frame } = mount(
    {
      ...harborReady,
      phase: 'traveling',
      mine: 'beacon',
      other: 'shell',
      clue: '独守礁石尖，转着光替归船数浪。',
      departedAt: '2026-12-20T03:59:00Z',
      returnsAt: '2026-12-20T04:00:30Z',
    },
    true,
    200,
    {
      ...harborReady,
      phase: 'traveling',
      stars: 1,
      mine: 'beacon',
      other: 'shell',
      clue: '木桩插进退潮处，屋檐挂满咸风。',
      departedAt: '2026-12-20T03:59:00Z',
      returnsAt: '2026-12-20T04:00:30Z',
      album: [harborCard],
      albums: { changan: [], harbor: [harborCard], chongqing: [] },
    },
  );
  await screen.findByText(/独守礁石尖/);
  expect(frame).not.toHaveBeenCalled();

  const travelerImg = container.querySelector(
    'image[href="/api/v1/game/assets/harbor/travelers"]',
  );
  expect(travelerImg).not.toBeNull();
  fireEvent.error(travelerImg!);
  expect(container.querySelector('image[href="/api/v1/game/assets/harbor/travelers"]')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: '礁石灯塔' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith({
      round: 3,
      chapter: 'harbor',
      action: 'seek',
      step: 0,
      spot: 'lighthouse',
    }),
  );

  fireEvent.click(await screen.findByRole('button', { name: /图鉴 1\/6/ }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('贝映塔光');
  const cardImg = screen.getByRole('img', { name: '贝映塔光' });
  expect(cardImg.getAttribute('src')).toBe('/api/v1/game/assets/harbor/harbor_glint');
  fireEvent.error(cardImg);
  expect(dialog.textContent).toContain('明信片插图暂未配置');
});

it('supports Chongqing journey and private postcard/traveler asset paths', async () => {
  const cqCard = {
    first_light: 'camellia',
    second_light: 'tram',
    collected_at: traveling.returnsAt,
    copies: 1,
    best: 2,
  };
  const cqTraveling = {
    ...chongqingReady,
    phase: 'traveling',
    mine: 'tram',
    other: 'camellia',
    clue: '一根细索牵两岸，灯箱悬在江雾里。',
    departedAt: '2026-12-20T03:59:00Z',
    returnsAt: '2026-12-20T04:00:30Z',
    album: [cqCard],
    albums: { changan: [], harbor: [], chongqing: [cqCard] },
  };
  const { post, container } = mount(cqTraveling, true, 200, { ...cqTraveling, stars: 1 });
  await screen.findByText(/一根细索牵两岸/);
  expect(
    container.querySelector('image[href="/api/v1/game/assets/chongqing/travelers"]'),
  ).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '长江索道' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith({
      round: 5,
      chapter: 'chongqing',
      action: 'seek',
      step: 0,
      spot: 'cableway',
    }),
  );
  fireEvent.click(await screen.findByRole('button', { name: /图鉴 1\/6/ }));
  const cardImg = await screen.findByRole('img', { name: '茶香入雾' });
  expect(cardImg.getAttribute('src')).toBe('/api/v1/game/assets/chongqing/cq_mist');
});

it('discovers free keepsakes and gates milestone keepsakes until a postcard is collected', async () => {
  const { post } = mount(ready, true, 200, {
    ...ready,
    chapter: 'changan',
    albums: { changan: [], harbor: [], chongqing: [] },
    keepsakes: [
      {
        chapter: 'changan',
        id: 'jade_hare',
        found_by_role: 'owner',
        found_round: 1,
        found_at: traveling.returnsAt,
      },
    ],
    echoes: [],
  });
  await screen.findByText(/为纸兔挑一盏灯/);

  // Locked milestone keepsake blocks POST and shows unlock hint.
  fireEvent.click(screen.getByRole('button', { name: /暮鼓铜铃/ }));
  expect(post).not.toHaveBeenCalled();
  expect((await screen.findByRole('alert')).textContent).toContain('需先收集 1 张长安明信片');

  // Free keepsake posts cleanly.
  fireEvent.click(screen.getByRole('button', { name: /玉兔签/ }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith({
      round: 1,
      chapter: 'changan',
      action: 'keepsake',
      keepsake: 'jade_hare',
    }),
  );
  await screen.findByText(/已收录风物「玉兔签」/);
});

it('sends an outbound echo when eligible, resonates incoming beacon, and renders Tri-City Seal', async () => {
  const changanCard = {
    first_light: 'moon',
    second_light: 'moon',
    collected_at: traveling.returnsAt,
    copies: 1,
    best: 3,
  };
  const stateEligible = {
    ...ready,
    chapter: 'changan',
    album: [changanCard],
    albums: { changan: [changanCard], harbor: [], chongqing: [] },
    keepsakes: [
      {
        chapter: 'changan',
        id: 'jade_hare',
        found_by_role: 'owner',
        found_round: 1,
        found_at: traveling.returnsAt,
      },
    ],
    echoes: [],
  };
  const { post } = mount(stateEligible, true, 200, {
    ...stateEligible,
    echoes: [
      {
        id: 'changan_to_harbor',
        from_chapter: 'changan',
        to_chapter: 'harbor',
        sent_by_role: 'owner',
        sent_at: traveling.returnsAt,
      },
    ],
  });
  fireEvent.click(await screen.findByRole('button', { name: /寄一束花灯到港湾/ }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith({
      round: 1,
      chapter: 'changan',
      action: 'send_echo',
      echo: 'changan_to_harbor',
    }),
  );

  // Incoming echo beacon on Harbor + resonate action.
  cleanup();
  const harborPending = {
    ...harborReady,
    echoes: [
      {
        id: 'changan_to_harbor',
        from_chapter: 'changan',
        to_chapter: 'harbor',
        sent_by_role: 'owner',
        sent_at: traveling.returnsAt,
      },
    ],
  };
  const hMount = mount(harborPending, true, 200, {
    ...harborPending,
    echoes: [
      {
        ...harborPending.echoes[0],
        acknowledged_at: traveling.returnsAt,
      },
    ],
  });
  fireEvent.click(await screen.findByRole('button', { name: /共鸣来自长安的灯火/ }));
  await waitFor(() =>
    expect(hMount.post).toHaveBeenCalledWith({
      round: 3,
      chapter: 'harbor',
      action: 'resonate',
      echo: 'changan_to_harbor',
    }),
  );

  // All 3 echoes resonated -> Tri-City Seal in Passport + Changan camellia accent.
  cleanup();
  const allResonated = {
    ...stateEligible,
    echoes: [
      {
        id: 'changan_to_harbor',
        from_chapter: 'changan',
        to_chapter: 'harbor',
        sent_by_role: 'owner',
        sent_at: traveling.returnsAt,
        acknowledged_at: traveling.returnsAt,
      },
      {
        id: 'harbor_to_chongqing',
        from_chapter: 'harbor',
        to_chapter: 'chongqing',
        sent_by_role: 'partner',
        sent_at: traveling.returnsAt,
        acknowledged_at: traveling.returnsAt,
      },
      {
        id: 'chongqing_to_changan',
        from_chapter: 'chongqing',
        to_chapter: 'changan',
        sent_by_role: 'owner',
        sent_at: traveling.returnsAt,
        acknowledged_at: traveling.returnsAt,
      },
    ],
  };
  const { container } = mount(allResonated, true);
  await screen.findByText(/为纸兔挑一盏灯/);
  expect(container.querySelector('[data-echo-accent="changan"]')).not.toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /图鉴 1\/6/ }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('三城游记 · 集物志');

  fireEvent.click(within(dialog).getByRole('tab', { name: /港湾 0\/6/ }));
  expect(dialog.textContent).toContain('海面三盏渔火');

  const keepsakesTab = within(dialog).getByRole('tab', { name: /风物志 1\/9/ });
  fireEvent.mouseDown(keepsakesTab, { button: 0 });
  fireEvent.click(keepsakesTab);
  expect(dialog.textContent).toContain('玉兔签');
  expect(dialog.textContent).toContain('主理人 · 第 1 程拾得');

  const echoesTab = within(dialog).getByRole('tab', { name: /跨城回响 3\/3/ });
  fireEvent.mouseDown(echoesTab, { button: 0 });
  fireEvent.click(echoesTab);
  expect(dialog.textContent).toContain('三城合璧');
  fireEvent.click(within(dialog).getByRole('button', { name: '关闭图鉴' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('defaults sound toggle to muted and toggles cleanly without throwing in jsdom', async () => {
  mount(ready, true);
  const toggle = await screen.findByRole('button', { name: '声音关' });
  expect(toggle.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(toggle);
  const active = screen.getByRole('button', { name: '声音开' });
  expect(active.getAttribute('aria-pressed')).toBe('true');
});

it('rejects invalid multi-chapter payloads fail-closed', async () => {
  mount({ ...ready, chapter: 'atlantis' });
  expect((await screen.findByRole('alert')).textContent).toContain('存档格式异常');

  cleanup();
  mount({ ...harborReady, mine: 'moon' });
  expect((await screen.findByRole('alert')).textContent).toContain('存档格式异常');
});
