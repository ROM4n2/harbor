import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, BookOpen, RefreshCw, Send, Volume2, VolumeX } from 'lucide-react';
import { HarborApiError } from '@/shared/api/harborApi';
import { Button } from '@/shared/ui/button';
import { ChapterStage } from './ChapterStage';
import { Emblem, lamps } from './Cutouts';
import { harborTokens } from './HarborSpread';
import { chongqingTokens } from './ChongqingSpread';
import { readJourney, tripTime } from './journey';
import { PassportDialog, type PassportTab } from './PassportDialog';
import { CHAPTER_ORDER, CHAPTERS, ECHOES, storyIndex } from './registry';
import { playChime } from './sound';
import type { ChapterId, Move, Snapshot } from './types';
import './lantern.css';
import './harbor.css';
import './chongqing.css';

const TOKEN_ASSETS: Readonly<Record<ChapterId, Readonly<Record<string, string>>>> = {
  changan: lamps,
  harbor: harborTokens,
  chongqing: chongqingTokens,
};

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

export default function LanternGame({
  userId,
  onExpired,
}: {
  userId: string;
  onExpired: () => void;
}) {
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
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [selectedLight, setSelectedLight] = useState<string>('moon');
  const [passportOpen, setPassportOpen] = useState(false);
  const [passportTab, setPassportTab] = useState<PassportTab>('postcards');
  const [postcardChapter, setPostcardChapter] = useState<ChapterId>('changan');
  const [selectedPostcard, setSelectedPostcard] = useState<number | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const small = window.matchMedia?.('(max-width: 920px)');
    const unfold = () => {
      if (small?.matches) setFolded(false);
    };
    small?.addEventListener?.('change', unfold);
    return () => small?.removeEventListener?.('change', unfold);
  }, []);

  const activeChapterId: ChapterId = game.data?.chapter ?? 'changan';
  const activeChapter = CHAPTERS[activeChapterId];

  useEffect(() => {
    if (!Object.hasOwn(activeChapter.tokens, selectedLight)) {
      setSelectedLight(activeChapter.tokenOrder[0]);
    }
  }, [activeChapter, selectedLight]);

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

      if (action.action === 'light') playChime('light', soundEnabled);
      else if (action.action === 'seek') playChime('seek', soundEnabled);
      else if (action.action === 'keepsake') {
        playChime('keepsake', soundEnabled);
        const foundSpec = CHAPTERS[action.chapter].keepsakes.find((k) => k.id === action.keepsake);
        if (foundSpec) setNotice(`已收录风物「${foundSpec.name}」。`);
      } else if (action.action === 'send_echo') {
        playChime('echo', soundEnabled);
        setNotice(`已寄出跨城回响，切换到${CHAPTERS[ECHOES[action.echo].to].shortName}即可点亮信标。`);
      } else if (action.action === 'resonate') {
        playChime('echo', soundEnabled);
        setNotice(`回响共鸣成功！${CHAPTERS[action.chapter].shortName}纸景已添一处新印记。`);
      } else if (action.action === 'chapter') {
        setSelectedLight(CHAPTERS[action.chapter].tokenOrder[0]);
        setPostcardChapter(action.chapter);
        setSelectedPostcard(null);
      } else if (action.action === 'collect') {
        playChime('collect', soundEnabled);
        const latest = next.albums[next.chapter];
        setPostcardChapter(next.chapter);
        setPassportTab('postcards');
        setSelectedPostcard(
          latest.length ? storyIndex(next.chapter, latest[0].first_light, latest[0].second_light) : null,
        );
        setPassportOpen(true);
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
  useEffect(() => setNotice(''), [data?.round, data?.stars, data?.phase, data?.chapter]);

  const denied = [game.error, move.error].find(
    (err) => err instanceof HarborApiError && [401, 403].includes(err.status),
  );
  useEffect(() => {
    if (denied instanceof HarborApiError && denied.status === 401) onExpired();
  }, [denied, onExpired]);

  const error = denied ?? game.error;
  const loading = game.isPending;
  const busy = move.isPending;
  const album = data ? data.albums[activeChapterId] : [];
  const tokenMap = TOKEN_ASSETS[activeChapterId];
  const currentLight =
    data?.mine && Object.hasOwn(activeChapter.tokens, data.mine)
      ? data.mine
      : Object.hasOwn(activeChapter.tokens, selectedLight)
        ? selectedLight
        : activeChapter.tokenOrder[0];

  const choose = Boolean(data && !data.mine);
  const hunting = data?.phase === 'traveling' && data.stars < 3;
  const returned = data?.phase === 'returned';
  const waiting = data?.phase === 'waiting' && Boolean(data.mine);
  const canSwitchChapter = Boolean(data && data.phase === 'ready' && !busy);

  const chapterKeepsakes = data
    ? data.keepsakes.filter((item) => item.chapter === activeChapterId)
    : [];
  const outboundEchoSpec = ECHOES[activeChapter.outboundEcho];
  const outboundEchoSent = Boolean(data?.echoes.some((e) => e.id === activeChapter.outboundEcho));
  const canSendEcho = Boolean(
    data && album.length >= 1 && chapterKeepsakes.length >= 1 && !outboundEchoSent,
  );

  const incomingEchoRecord = data?.echoes.find((e) => e.id === activeChapter.incomingEcho);
  const incomingEchoed = Boolean(incomingEchoRecord?.acknowledged_at);

  const headline = !data
    ? ''
    : choose
      ? data.other
        ? activeChapter.partnerWaitingHeadline
        : activeChapter.readyHeadline
      : waiting
        ? activeChapter.waitingHeadline
        : returned
          ? activeChapter.returnedHeadline
          : activeChapter.traveling;

  const hint = !data
    ? ''
    : choose
      ? data.other
        ? `对方点了${activeChapter.tokens[data.other] ?? data.other}，你点亮后${activeChapter.courierName}就出发。`
        : activeChapter.readyHint
      : waiting
        ? `你的${activeChapter.tokens[currentLight] ?? currentLight}已亮。可以先离开，等对方点灯。`
        : returned
          ? activeChapter.returnedHint
          : hunting
            ? data.clue ?? ''
            : activeChapter.threeStarsHint;

  const openPassport = () => {
    if (!data) return;
    setPostcardChapter(activeChapterId);
    setPassportTab('postcards');
    setSelectedPostcard(
      album.length ? storyIndex(activeChapterId, album[0].first_light, album[0].second_light) : null,
    );
    setPassportOpen(true);
  };

  return (
    <main className="lantern-game" data-chapter={activeChapter.id}>
      <header className="lantern-bar">
        <Link to="/">
          <ArrowLeft size={16} />
          工作台
        </Link>
        <h1>
          {activeChapter.title}
          <small>{activeChapter.subtitle}</small>
        </h1>
        {!error && data && (
          <div className="lantern-tools">
            <button
              className="lantern-sound"
              type="button"
              aria-pressed={soundEnabled}
              aria-label={soundEnabled ? '声音开' : '声音关'}
              title={soundEnabled ? '声音已开启，点击静音' : '声音已静音，点击开启'}
              onClick={() => setSoundEnabled((prev) => !prev)}
            >
              {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
            <button
              className="lantern-fold"
              type="button"
              aria-expanded={!folded}
              onClick={() => setFolded((value) => !value)}
            >
              {folded ? '展开纸景' : '合起纸景'}
            </button>
            <button type="button" onClick={openPassport}>
              <BookOpen size={17} />
              图鉴 {album.length}/{activeChapter.stories.length}
            </button>
          </div>
        )}
      </header>

      {!error && data && (
        <nav className="chapter-switcher" aria-label="章节切换">
          {CHAPTER_ORDER.map((id) => {
            const cfg = CHAPTERS[id];
            const isActive = id === activeChapterId;
            const hasPendingBeacon = data.echoes.some(
              (e) => e.to_chapter === id && !e.acknowledged_at,
            );
            const disabled = busy || (!isActive && data.phase !== 'ready');
            return (
              <button
                key={id}
                type="button"
                className="chapter-tab"
                aria-pressed={isActive}
                disabled={disabled}
                title={
                  !isActive && !canSwitchChapter ? '本程结束后可切换章节' : cfg.title
                }
                onClick={() => {
                  if (!isActive && canSwitchChapter) {
                    move.mutate({ round: data.round, chapter: id, action: 'chapter' });
                  }
                }}
              >
                {cfg.shortName}
                {hasPendingBeacon && (
                  <span className="chapter-echo-dot" aria-label="有待共鸣回响" />
                )}
              </button>
            );
          })}
          {data.phase !== 'ready' && (
            <span className="chapter-lock-note">本程结束后可切换章节</span>
          )}
        </nav>
      )}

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
            <ChapterStage
              folded={folded}
              data={data}
              light={currentLight}
              busy={busy}
              echoed={incomingEchoed}
              pendingEcho={Boolean(incomingEchoRecord && !incomingEchoRecord.acknowledged_at)}
              seek={(spot) =>
                move.mutate({
                  action: 'seek',
                  chapter: data.chapter,
                  round: data.round,
                  step: data.stars,
                  spot,
                })
              }
              collectKeepsake={(keepsakeId, locked, hintText) => {
                if (locked) {
                  setNotice(hintText);
                  return;
                }
                move.mutate({
                  action: 'keepsake',
                  chapter: data.chapter,
                  round: data.round,
                  keepsake: keepsakeId,
                });
              }}
              resonate={() =>
                move.mutate({
                  action: 'resonate',
                  chapter: data.chapter,
                  round: data.round,
                  echo: activeChapter.incomingEcho,
                })
              }
            />
            <button
              type="button"
              className="lantern-cover"
              tabIndex={folded ? 0 : -1}
              aria-hidden={!folded}
              aria-label={activeChapter.openLabel}
              onClick={() => setFolded(false)}
            >
              <span>{activeChapter.cover}</span>
              <small>{activeChapter.coverSubtitle}</small>
            </button>
          </div>

          <section className="lantern-ticket">
            <div className="lantern-copy">
              <small>
                {activeChapter.scene}　/　第 {data.round} 程
              </small>
              <h2 aria-live="polite">{headline}</h2>
              <p>{folded ? '点击书封重新展开，合起时行程照常继续。' : hint}</p>
              {hunting && !folded && (
                <p className="lantern-clue">双人寻星 {data.stars}/3 · 根据灯谜，点画里的星标</p>
              )}
              {canSendEcho && (
                <button
                  type="button"
                  className="lantern-echo-cta"
                  disabled={busy}
                  onClick={() =>
                    move.mutate({
                      action: 'send_echo',
                      chapter: data.chapter,
                      round: data.round,
                      echo: activeChapter.outboundEcho,
                    })
                  }
                >
                  <Send size={14} />
                  {outboundEchoSpec.label}
                </button>
              )}
            </div>

            {choose ? (
              <div className="lantern-actions">
                <div className="lantern-options" role="group" aria-label="选灯预览">
                  {activeChapter.tokenOrder.map((id) => (
                    <button
                      type="button"
                      key={id}
                      aria-pressed={currentLight === id}
                      disabled={busy}
                      onClick={() => {
                        setSelectedLight(id);
                        setFolded(false);
                      }}
                    >
                      <Emblem light={id} chapter={activeChapterId} srcMap={tokenMap} />
                      {activeChapter.tokens[id]}
                    </button>
                  ))}
                </div>
                <Button
                  className="lantern-send"
                  disabled={busy}
                  onClick={() =>
                    move.mutate({
                      round: data.round,
                      chapter: data.chapter,
                      action: 'light',
                      light: currentLight,
                    })
                  }
                >
                  点亮{activeChapter.tokens[currentLight]} <ArrowRight size={17} />
                </Button>
              </div>
            ) : (
              <div className="lantern-status">
                <Emblem light={currentLight} chapter={activeChapterId} srcMap={tokenMap} />
                {data.other && (
                  <Emblem light={data.other} chapter={activeChapterId} srcMap={tokenMap} />
                )}
                {returned ? (
                  <Button
                    className="lantern-send"
                    disabled={busy}
                    onClick={() =>
                      move.mutate({ round: data.round, chapter: data.chapter, action: 'collect' })
                    }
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
                          background: activeChapter.tokenHues[currentLight],
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
            {notice && (
              <p role="alert" className="text-red-900 w-full text-sm">
                {notice}
              </p>
            )}
          </section>

          <PassportDialog
            open={passportOpen}
            onOpenChange={setPassportOpen}
            data={data}
            activeTab={passportTab}
            onTabChange={setPassportTab}
            postcardChapter={postcardChapter}
            onPostcardChapterChange={setPostcardChapter}
            selectedPostcard={selectedPostcard}
            onSelectPostcard={setSelectedPostcard}
            tokenAssets={TOKEN_ASSETS}
          />
        </>
      )}
    </main>
  );
}
