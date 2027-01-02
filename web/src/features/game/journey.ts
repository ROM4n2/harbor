import { requestJson } from '@/shared/api/harborApi';
import {
  CHAPTER_ORDER,
  ECHOES,
  getKeepsakeSpec,
  isChapterId,
  isEchoId,
  isTokenForChapter,
  storyIndex,
} from './registry';
import type {
  AlbumCard,
  ChapterId,
  EchoRecord,
  Journey,
  KeepsakeRecord,
  Move,
  Snapshot,
} from './types';

function isValidAlbum(chapter: ChapterId, value: unknown): value is AlbumCard[] {
  if (!Array.isArray(value)) return false;
  return value.every(
    (card) =>
      card &&
      typeof card === 'object' &&
      typeof card.first_light === 'string' &&
      typeof card.second_light === 'string' &&
      storyIndex(chapter, card.first_light, card.second_light) >= 0 &&
      Number.isFinite(Date.parse(card.collected_at)) &&
      Number.isInteger(card.copies) &&
      card.copies > 0 &&
      Number.isInteger(card.best) &&
      card.best >= 0 &&
      card.best <= 3 &&
      (card.title === undefined || typeof card.title === 'string') &&
      (card.body === undefined || typeof card.body === 'string'),
  );
}

function isValidRole(value: unknown): value is 'owner' | 'partner' {
  return value === 'owner' || value === 'partner';
}

function isValidKeepsakes(value: unknown): value is KeepsakeRecord[] {
  if (!Array.isArray(value)) return false;
  return value.every(
    (item) =>
      item &&
      typeof item === 'object' &&
      isChapterId(item.chapter) &&
      typeof item.id === 'string' &&
      Boolean(getKeepsakeSpec(item.chapter, item.id)) &&
      isValidRole(item.found_by_role) &&
      Number.isInteger(item.found_round) &&
      item.found_round > 0 &&
      Number.isFinite(Date.parse(item.found_at)),
  );
}

function isValidEchoes(value: unknown): value is EchoRecord[] {
  if (!Array.isArray(value)) return false;
  return value.every((item) => {
    if (!item || typeof item !== 'object') return false;
    const rawId = (item as { id?: unknown }).id;
    if (!isEchoId(rawId)) return false;
    const spec = ECHOES[rawId];
    const ack = (item as { acknowledged_at?: unknown }).acknowledged_at;
    return (
      item.from_chapter === spec.from &&
      item.to_chapter === spec.to &&
      isValidRole(item.sent_by_role) &&
      Number.isFinite(Date.parse(item.sent_at)) &&
      (ack === undefined || ack === null || (typeof ack === 'string' && Number.isFinite(Date.parse(ack))))
    );
  });
}

function normalizeEchoes(raw: unknown): EchoRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item: EchoRecord & { acknowledged_at?: string | null }) => ({
    id: item.id,
    from_chapter: item.from_chapter,
    to_chapter: item.to_chapter,
    sent_by_role: item.sent_by_role,
    sent_at: item.sent_at,
    ...(item.acknowledged_at ? { acknowledged_at: item.acknowledged_at } : {}),
  }));
}

type RawJourney = Omit<Journey, 'chapter' | 'albums' | 'keepsakes' | 'echoes'> & {
  chapter?: unknown;
  albums?: unknown;
  keepsakes?: unknown;
  echoes?: unknown;
};

export async function readJourney(signal?: AbortSignal, move?: Move): Promise<Snapshot> {
  const value = await requestJson<RawJourney>(
    '/api/v1/game',
    move
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(move),
        }
      : { signal },
  );

  // Gracefully default omitted multi-chapter fields for legacy mock payloads,
  // while strictly rejecting invalid explicit values.
  const chapterRaw = value.chapter;
  if (chapterRaw !== undefined && !isChapterId(chapterRaw)) {
    throw new Error('灯市存档格式异常，请重新读取');
  }
  const chapter: ChapterId = chapterRaw ?? 'changan';

  const choices = [value.mine, value.other].filter(Boolean);
  const server = Date.parse(value.serverTime);
  const end = Date.parse(value.returnsAt ?? '');
  const underway = value.phase === 'traveling' || value.phase === 'returned';

  if (
    !Number.isInteger(value.stars) ||
    value.stars < 0 ||
    value.stars > 3 ||
    (value.phase === 'traveling' && value.stars < 3 && !value.clue) ||
    !Number.isSafeInteger(value.round) ||
    value.round < 1 ||
    !Number.isFinite(server) ||
    (value.phase === 'traveling' && server >= end) ||
    (value.phase === 'returned' && server < end) ||
    ![value.mine, value.other].every((item) => item === '' || isTokenForChapter(chapter, item)) ||
    (underway
      ? choices.length !== 2 || !(end > Date.parse(value.departedAt ?? ''))
      : value.phase === 'waiting'
        ? choices.length !== 1
        : value.phase !== 'ready' || choices.length !== 0) ||
    !isValidAlbum(chapter, value.album)
  ) {
    throw new Error('灯市存档格式异常，请重新读取');
  }

  let albums: Record<ChapterId, AlbumCard[]>;
  if (value.albums === undefined) {
    albums = {
      changan: [],
      harbor: [],
      chongqing: [],
      [chapter]: value.album,
    };
  } else {
    if (!value.albums || typeof value.albums !== 'object') {
      throw new Error('灯市存档格式异常，请重新读取');
    }
    const rawAlbums = value.albums as Record<string, unknown>;
    const normalized = {} as Record<ChapterId, AlbumCard[]>;
    for (const id of CHAPTER_ORDER) {
      const list = rawAlbums[id] ?? [];
      if (!isValidAlbum(id, list)) {
        throw new Error('灯市存档格式异常，请重新读取');
      }
      normalized[id] = list;
    }
    albums = normalized;
  }

  if (value.keepsakes !== undefined && !isValidKeepsakes(value.keepsakes)) {
    throw new Error('灯市存档格式异常，请重新读取');
  }
  const keepsakes: KeepsakeRecord[] = value.keepsakes ?? [];

  if (value.echoes !== undefined && !isValidEchoes(value.echoes)) {
    throw new Error('灯市存档格式异常，请重新读取');
  }
  const echoes: EchoRecord[] = normalizeEchoes(value.echoes);

  return {
    ...value,
    chapter,
    albums,
    keepsakes,
    echoes,
    sampled: performance.now(),
  };
}

// Monotonic elapsed time is only an interpolation from the last UTC snapshot.
// A suspended tab or a late frame cannot advance the authoritative round.
export function tripTime(s: Snapshot) {
  if (s.phase !== 'traveling') return { left: 0, progress: s.phase === 'returned' ? 1 : 0 };
  const now = Date.parse(s.serverTime) + (performance.now() - s.sampled);
  const end = Date.parse(s.returnsAt!);
  const left = Math.max(0, end - now);
  return { left, progress: Math.max(0, 1 - left / (end - Date.parse(s.departedAt!))) };
}
