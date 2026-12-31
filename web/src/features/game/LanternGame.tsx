import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, BookOpen, RefreshCw, X } from 'lucide-react';
import { HarborApiError } from '@/shared/api/harborApi';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogDescription } from '@/shared/ui/dialog';
import { readJourney, tripTime, type Move, type Snapshot } from './journey';
import { NightStage } from './NightStage';
import { Emblem } from './Cutouts';
import { chapter, lights, hues, stories, storyIndex, type Light } from './changan';
import './lantern.css';

function useArrival(data?: Snapshot) {
  const [seconds, setSeconds] = useState(0);
  const client = useQueryClient();
  useEffect(() => {
    if (data?.phase !== 'traveling') return;
    let timer: number;
    const update = () => {
      const { left } = tripTime(data);
      setSeconds(Math.ceil(left / 1000));
      if (left > 0) timer = window.setTimeout(update, Math.min(left, 1000));
      else void client.invalidateQueries({ queryKey: ['space', 'lanterns'] });
    };
    update();
    return () => window.clearTimeout(timer);
  }, [data, client]);
  return [Math.floor(seconds / 60), seconds % 60].map((t) => String(t).padStart(2, '0')).join(':');
}

function Album({
  data,
  selected,
  setSelected,
}: {
  data: Snapshot;
  selected: number | null;
  setSelected: (i: number | null) => void;
}) {
  const [imageErrorFor, setImageErrorFor] = useState<number | null>(null);
  useEffect(() => {
    setImageErrorFor(null);
  }, [selected]);
  const cards = data.album.map((c) => storyIndex(c.first_light, c.second_light));
  const current = selected === null ? undefined : stories[selected];
  const owned = selected === null ? undefined : data.album[cards.indexOf(selected)];
  const cardTitle = owned?.title || current?.title || '';
  const cardBody = owned?.body || current?.body || '';
  return (
    <Dialog
      open={selected !== null}
      onOpenChange={(value) => {
        if (!value) setSelected(null);
      }}
    >
      <DialogContent tone="neutral" className="lantern-album">
        <div className="flex items-center justify-between">
          <DialogTitle>
            {chapter.album} · {cards.length} / {stories.length}
          </DialogTitle>
          <DialogClose aria-label="关闭图鉴" className="p-2">
            <X size={20} />
          </DialogClose>
        </div>
        <DialogDescription className="text-sm">{chapter.albumHint}</DialogDescription>
        {current && owned && (
          <article className="lantern-print">
            {imageErrorFor === selected ? (
              <div className="lantern-art flex items-center justify-center bg-[#231f3b]/10 text-sm opacity-75">
                明信片插图暂未配置
              </div>
            ) : (
              <img
                className="lantern-art"
                src={current.image}
                alt={cardTitle}
                onError={() => setImageErrorFor(selected)}
              />
            )}
            <div className="flex justify-between items-center mt-3">
              <h3>
                {cardTitle} {owned.best === 3 && <b className="lantern-seal">三星</b>}
              </h3>
              <small>
                {new Date(owned.collected_at).toLocaleDateString('zh-CN')} · 共 {owned.copies} 次
              </small>
            </div>
            <p>{cardBody}</p>
          </article>
        )}
        <div className="grid grid-cols-3 gap-2 mt-5">
          {stories.map(({ pair: [a, b], title }, i) => {
            const entryIndex = cards.indexOf(i);
            const entry = entryIndex >= 0 ? data.album[entryIndex] : undefined;
            return (
              <button
                type="button"
                key={a + '-' + b}
                disabled={!entry}
                aria-pressed={selected === i}
                className="lantern-stamp"
                onClick={() => {
                  setImageErrorFor(null);
                  setSelected(i);
                }}
              >
                <span className="flex justify-center">
                  <Emblem light={a} />
                  <Emblem light={b} />
                </span>
                {entry ? entry.title || title : '未寄达'}
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function LanternGame({ userId, onExpired }: { userId: string; onExpired: () => void }) {
  const client = useQueryClient();
  const queryKey = ['space', 'lanterns', userId];
  const game = useQuery({
    queryKey,
    queryFn: ({ signal }) => readJourney(signal),
    refetchOnWindowFocus: 'always',
    staleTime: 0,
    gcTime: 0,
    refetchInterval: (query) =>
      query.state.error ? false : query.state.data?.phase === 'traveling' ? 3500 : 6000,
  });
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    const small = window.matchMedia?.('(max-width: 920px)');
    const unfold = () => {
      if (small?.matches) setFolded(false);
    };
    small?.addEventListener?.('change', unfold);
    return () => small?.removeEventListener?.('change', unfold);
  }, []);
  const [light, setLight] = useState<Light>('moon');
  const [selected, setSelected] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const move = useMutation({
    gcTime: 0,
    mutationFn: (action: Move) => readJourney(undefined, action),
    onMutate: async () => {
      setNotice('');
      await client.cancelQueries({ queryKey });
    },
    onSuccess: async (next, action) => {
      await client.cancelQueries({ queryKey });
      if (!client.getQueryState(queryKey)) return;
      client.setQueryData<Snapshot>(queryKey, (prior) =>
        prior && Date.parse(prior.serverTime) > Date.parse(next.serverTime) ? prior : next,
      );
      if (action.action === 'collect' && next.album.length) {
        const c = next.album[0];
        setSelected(storyIndex(c.first_light, c.second_light));
      }
    },
    onError: (err) => {
      if (err instanceof HarborApiError && err.code === 'wrong_star') {
        setNotice('这颗星还没亮，再读读灯谜。');
        return;
      }
      const conflict = err instanceof HarborApiError && err.status === 409;
      setNotice(conflict ? '灯市有了新动静，已重新读档。' : err.message);
      if (!(err instanceof HarborApiError && [401, 403].includes(err.status))) void game.refetch();
    },
  });
  const data = game.data;
  const clock = useArrival(data);
  useEffect(() => setNotice(''), [data?.round, data?.stars, data?.phase]);
  const denied = [game.error, move.error].find(
    (err) => err instanceof HarborApiError && [401, 403].includes(err.status),
  );
  useEffect(() => {
    if (denied instanceof HarborApiError && denied.status === 401) onExpired();
  }, [denied, onExpired]);
  const error = denied ?? game.error;
  const loading = game.isPending;
  const busy = move.isPending;
  const album = data?.album ?? [];
  const choose = data && !data.mine;
  const hunting = data?.phase === 'traveling' && data.stars < 3;
  const current = data?.mine || light;
  const returned = data?.phase === 'returned';
  const waiting = data?.phase === 'waiting' && data.mine;
  const headline = choose
    ? data.other
      ? '接上另一盏灯'
      : '为纸兔挑一盏灯'
    : waiting
      ? '等另一盏灯'
      : returned
        ? '纸兔捎来了明信片'
        : chapter.traveling;
  const hint = choose
    ? data.other
      ? '对方点了' + lights[data.other] + '，你点亮后纸兔就出发。'
      : '两人各点一盏，纸兔夜游 90 秒，带回一张明信片。'
    : waiting
      ? '你的' + lights[current] + '已亮。可以先离开，等对方点灯。'
      : returned
        ? '拆开来信，放进两个人的图鉴。'
        : hunting
          ? data.clue
          : '三颗星齐了！纸兔会在明信片上盖一枚金印。';

  return (
    <main className="lantern-game" data-chapter={chapter.id}>
      <header className="lantern-bar">
        <Link to="/">
          <ArrowLeft size={16} />
          工作台
        </Link>
        <h1>
          {chapter.title}
          <small>{chapter.subtitle}</small>
        </h1>
        {!error && data && (
          <div className="lantern-tools">
            <button
              className="lantern-fold"
              type="button"
              aria-expanded={!folded}
              onClick={() => setFolded((value) => !value)}
            >
              {folded ? '展开纸景' : '合起纸景'}
            </button>
            <button
              type="button"
              onClick={() =>
                setSelected(album.length ? storyIndex(album[0].first_light, album[0].second_light) : -1)
              }
            >
              <BookOpen size={17} />
              图鉴 {album.length}/{stories.length}
            </button>
          </div>
        )}
      </header>
      {error || !data ? (
        <section className="lantern-error">
          {loading ? (
            '正在展开灯市…'
          ) : (
            <>
              <p role="alert">{error?.message}</p>
              <Button
                variant="neutral"
                onClick={() => {
                  move.reset();
                  void game.refetch();
                }}
              >
                重新读档
              </Button>
            </>
          )}
        </section>
      ) : (
        <>
          <div className="lantern-theatre" data-folded={folded}>
            <NightStage
              folded={folded}
              data={data}
              light={current}
              busy={busy}
              seek={(spot) =>
                move.mutate({ action: 'seek', round: data.round, step: data.stars, spot })
              }
            />
            <button
              type="button"
              className="lantern-cover"
              tabIndex={folded ? 0 : -1}
              aria-hidden={!folded}
              aria-label={chapter.openLabel}
              onClick={() => setFolded(false)}
            >
              <span>{chapter.cover}</span>
              <small>{chapter.coverSubtitle}</small>
            </button>
          </div>
          <section className="lantern-ticket">
            <div className="lantern-copy">
              <small>
                {chapter.scene}　/　第 {data.round} 程
              </small>
              <h2 aria-live="polite">{headline}</h2>
              <p>{folded ? '点击书封重新展开，合起时行程照常继续。' : hint}</p>
              {hunting && !folded && (
                <p className="lantern-clue">双人寻星 {data.stars}/3 · 根据灯谜，点画里的星标</p>
              )}
            </div>
            {choose ? (
              <div className="lantern-actions">
                <div className="lantern-options" role="group" aria-label="选灯预览">
                  {(Object.keys(lights) as Light[]).map((id) => (
                    <button
                      type="button"
                      key={id}
                      aria-pressed={light === id}
                      disabled={busy}
                      onClick={() => {
                        setLight(id);
                        setFolded(false);
                      }}
                    >
                      <Emblem light={id} />
                      {lights[id]}
                    </button>
                  ))}
                </div>
                <Button
                  className="lantern-send"
                  disabled={busy}
                  onClick={() => move.mutate({ round: data.round, action: 'light', light })}
                >
                  点亮{lights[light]} <ArrowRight size={17} />
                </Button>
              </div>
            ) : (
              <div className="lantern-status">
                <Emblem light={current} />
                {data.other && <Emblem light={data.other} />}
                {returned ? (
                  <Button
                    className="lantern-send"
                    disabled={busy}
                    onClick={() => move.mutate({ round: data.round, action: 'collect' })}
                  >
                    拆信入册 <ArrowRight size={18} />
                  </Button>
                ) : waiting ? (
                  <Button
                    variant="ghost"
                    disabled={game.isFetching}
                    onClick={() => void game.refetch()}
                  >
                    <RefreshCw size={16} />
                    看看进度
                  </Button>
                ) : (
                  <div>
                    <time>{clock}</time>
                    <div className="lantern-progress">
                      <span
                        style={{
                          width: tripTime(data).progress * 100 + '%',
                          background: hues[current],
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
            {notice && (
              <p role="alert" className="text-red-900">
                {notice}
              </p>
            )}
          </section>
          <Album data={data} selected={selected} setSelected={setSelected} />
        </>
      )}
    </main>
  );
}
