import { useEffect, useState } from 'react';
import { Award, Check, Lock, Sparkles, X } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { Emblem } from './Cutouts';
import {
  CHAPTER_ORDER,
  CHAPTERS,
  ECHO_ORDER,
  ECHOES,
  TOTAL_KEEPSAKES,
  TOTAL_POSTCARDS,
  storyIndex,
} from './registry';
import type { ChapterId, Snapshot } from './types';

export type PassportTab = 'postcards' | 'keepsakes' | 'echoes';

const ROLE_LABELS = { owner: '主理人', partner: '旅伴' } as const;

export function PassportDialog({
  open,
  onOpenChange,
  data,
  activeTab,
  onTabChange,
  postcardChapter,
  onPostcardChapterChange,
  selectedPostcard,
  onSelectPostcard,
  tokenAssets,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: Snapshot;
  activeTab: PassportTab;
  onTabChange: (tab: PassportTab) => void;
  postcardChapter: ChapterId;
  onPostcardChapterChange: (chapter: ChapterId) => void;
  selectedPostcard: number | null;
  onSelectPostcard: (index: number | null) => void;
  tokenAssets: Readonly<Record<ChapterId, Readonly<Record<string, string>>>>;
}) {
  const [imageErrorKey, setImageErrorKey] = useState<string | null>(null);

  useEffect(() => {
    setImageErrorKey(null);
  }, [postcardChapter, selectedPostcard, open]);

  const totalCollectedPostcards = CHAPTER_ORDER.reduce(
    (sum, id) => sum + data.albums[id].length,
    0,
  );
  const resonatedEchoCount = ECHO_ORDER.filter((id) =>
    data.echoes.some((e) => e.id === id && Boolean(e.acknowledged_at)),
  ).length;
  const triCitySealed = resonatedEchoCount === ECHO_ORDER.length;

  const viewChapter = CHAPTERS[postcardChapter];
  const viewAlbum = data.albums[postcardChapter];
  const viewCardIndices = viewAlbum.map((card) =>
    storyIndex(postcardChapter, card.first_light, card.second_light),
  );
  const currentStory =
    selectedPostcard !== null && selectedPostcard >= 0
      ? viewChapter.stories[selectedPostcard]
      : undefined;
  const currentOwned =
    selectedPostcard !== null && selectedPostcard >= 0
      ? viewAlbum[viewCardIndices.indexOf(selectedPostcard)]
      : undefined;
  const cardTitle = currentOwned?.title || currentStory?.title || '';
  const cardBody = currentOwned?.body || currentStory?.body || '';
  const cardKey = `${postcardChapter}:${selectedPostcard ?? -1}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent tone="neutral" className="lantern-album">
        <div className="flex items-center justify-between gap-3">
          <div>
            <DialogTitle>三城游记 · 集物志</DialogTitle>
            <DialogDescription className="text-sm mt-1">
              明信片 {totalCollectedPostcards}/{TOTAL_POSTCARDS} · 风物 {data.keepsakes.length}/
              {TOTAL_KEEPSAKES} · 回响共鸣 {resonatedEchoCount}/{ECHO_ORDER.length}
            </DialogDescription>
          </div>
          <DialogClose aria-label="关闭图鉴" className="p-2">
            <X size={20} />
          </DialogClose>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(value) => onTabChange(value as PassportTab)}
          className="mt-4"
        >
          <TabsList className="passport-tabs">
            <TabsTrigger value="postcards" className="passport-tab">
              明信片 {totalCollectedPostcards}/{TOTAL_POSTCARDS}
            </TabsTrigger>
            <TabsTrigger value="keepsakes" className="passport-tab">
              风物志 {data.keepsakes.length}/{TOTAL_KEEPSAKES}
            </TabsTrigger>
            <TabsTrigger value="echoes" className="passport-tab">
              跨城回响 {resonatedEchoCount}/{ECHO_ORDER.length}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="postcards" className="mt-4">
            <div className="passport-subtabs" role="tablist" aria-label="章节图鉴">
              {CHAPTER_ORDER.map((id) => {
                const cfg = CHAPTERS[id];
                const count = data.albums[id].length;
                const active = postcardChapter === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className="passport-subtab"
                    onClick={() => {
                      onPostcardChapterChange(id);
                      const nextAlbum = data.albums[id];
                      onSelectPostcard(
                        nextAlbum.length
                          ? storyIndex(id, nextAlbum[0].first_light, nextAlbum[0].second_light)
                          : null,
                      );
                    }}
                  >
                    {cfg.shortName} {count}/{cfg.stories.length}
                  </button>
                );
              })}
            </div>
            <p className="text-sm mt-2 opacity-85">{viewChapter.albumHint}</p>

            {currentStory && currentOwned && (
              <article className="lantern-print">
                {imageErrorKey === cardKey ? (
                  <div className="lantern-art lantern-art-fallback flex items-center justify-center text-sm opacity-80">
                    明信片插图暂未配置
                  </div>
                ) : (
                  <img
                    className="lantern-art"
                    src={currentStory.image}
                    alt={cardTitle}
                    onError={() => setImageErrorKey(cardKey)}
                  />
                )}
                <div className="flex justify-between items-center mt-3">
                  <h3>
                    {cardTitle} {currentOwned.best === 3 && <b className="lantern-seal">三星</b>}
                  </h3>
                  <small>
                    {new Date(currentOwned.collected_at).toLocaleDateString('zh-CN')} · 共{' '}
                    {currentOwned.copies} 次
                  </small>
                </div>
                <p>{cardBody}</p>
              </article>
            )}

            <div className="grid grid-cols-3 gap-2 mt-5">
              {viewChapter.stories.map(({ pair: [a, b], title }, i) => {
                const entryIndex = viewCardIndices.indexOf(i);
                const entry = entryIndex >= 0 ? viewAlbum[entryIndex] : undefined;
                return (
                  <button
                    type="button"
                    key={`${postcardChapter}-${a}-${b}`}
                    disabled={!entry}
                    aria-pressed={selectedPostcard === i}
                    className="lantern-stamp"
                    onClick={() => {
                      setImageErrorKey(null);
                      onSelectPostcard(i);
                    }}
                  >
                    <span className="flex justify-center">
                      <Emblem light={a} chapter={postcardChapter} srcMap={tokenAssets[postcardChapter]} />
                      <Emblem light={b} chapter={postcardChapter} srcMap={tokenAssets[postcardChapter]} />
                    </span>
                    {entry ? entry.title || title : '未寄达'}
                  </button>
                );
              })}
            </div>
          </TabsContent>

          <TabsContent value="keepsakes" className="mt-4 space-y-4">
            {CHAPTER_ORDER.map((chapterId) => {
              const cfg = CHAPTERS[chapterId];
              const hasPostcard = data.albums[chapterId].length > 0;
              return (
                <section key={chapterId} className="keepsake-group">
                  <h3>
                    {cfg.title} · {cfg.shortName}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2">
                    {cfg.keepsakes.map((spec) => {
                      const found = data.keepsakes.find(
                        (k) => k.chapter === chapterId && k.id === spec.id,
                      );
                      const locked = !found && spec.requiresPostcard && !hasPostcard;
                      return (
                        <div
                          key={spec.id}
                          className="keepsake-card"
                          data-state={found ? 'found' : locked ? 'locked' : 'available'}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <strong>{spec.name}</strong>
                            {found ? (
                              <Check size={15} aria-label="已收集" />
                            ) : locked ? (
                              <Lock size={14} aria-label="未解锁" />
                            ) : (
                              <Sparkles size={14} aria-label="可拾取" />
                            )}
                          </div>
                          <p className="text-xs mt-1 leading-relaxed">
                            {found ? spec.description : spec.hint}
                          </p>
                          <small className="block mt-2 opacity-80">
                            {found
                              ? `${ROLE_LABELS[found.found_by_role]} · 第 ${found.found_round} 程拾得`
                              : locked
                                ? '需先收下本章明信片'
                                : '可在纸景中点击拾取'}
                          </small>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </TabsContent>

          <TabsContent value="echoes" className="mt-4 space-y-3">
            <div className="echo-cycle" aria-label="三城回响循环">
              <span>长安</span>
              <span aria-hidden>→</span>
              <span>港湾</span>
              <span aria-hidden>→</span>
              <span>山城</span>
              <span aria-hidden>→</span>
              <span>长安</span>
            </div>

            {triCitySealed && (
              <div className="tri-city-seal" role="status">
                <Award size={20} />
                <div>
                  <strong>三城合璧</strong>
                  <p className="text-xs">三段跨城回响皆已共鸣，三座城市的纸景已彼此相连。</p>
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              {ECHO_ORDER.map((id) => {
                const spec = ECHOES[id];
                const record = data.echoes.find((item) => item.id === id);
                const resonated = Boolean(record?.acknowledged_at);
                return (
                  <div
                    key={id}
                    className="echo-card"
                    data-state={resonated ? 'resonated' : record ? 'sent' : 'pending'}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong>
                        {CHAPTERS[spec.from].shortName} → {CHAPTERS[spec.to].shortName} ·{' '}
                        {spec.label}
                      </strong>
                      <span className="echo-badge">
                        {resonated ? '已共鸣' : record ? '待共鸣' : '未寄出'}
                      </span>
                    </div>
                    <p className="text-xs mt-1 leading-relaxed">
                      {record ? spec.message : spec.unlockHint}
                    </p>
                    {record && (
                      <small className="block mt-1.5 opacity-80">
                        {ROLE_LABELS[record.sent_by_role]}寄出于{' '}
                        {new Date(record.sent_at).toLocaleDateString('zh-CN')}
                        {record.acknowledged_at
                          ? ` · 共鸣于 ${new Date(record.acknowledged_at).toLocaleDateString('zh-CN')}`
                          : ` · 切换至${CHAPTERS[spec.to].shortName}点亮信标`}
                      </small>
                    )}
                  </div>
                );
              })}
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
