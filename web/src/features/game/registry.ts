import { geometryManifest } from '@/shared/stage/geometry';
import { changanChapter } from './chapters/changan';
import { chongqingChapter } from './chapters/chongqing';
import { harborChapter } from './chapters/harbor';
import type {
  ChapterConfig,
  ChapterId,
  EchoId,
  EchoSpec,
  KeepsakeSpec,
  ZonePoint,
  ZoneRect,
} from './types';

export const CHAPTER_ORDER: readonly ChapterId[] = ['changan', 'harbor', 'chongqing'];

export const CHAPTERS: Readonly<Record<ChapterId, ChapterConfig>> = {
  changan: changanChapter,
  harbor: harborChapter,
  chongqing: chongqingChapter,
};

export const ECHO_ORDER: readonly EchoId[] = [
  'changan_to_harbor',
  'harbor_to_chongqing',
  'chongqing_to_changan',
];

export const ECHOES: Readonly<Record<EchoId, EchoSpec>> = {
  changan_to_harbor: {
    id: 'changan_to_harbor',
    from: 'changan',
    to: 'harbor',
    label: '寄一束花灯到港湾',
    beaconLabel: '共鸣来自长安的灯火',
    message: '纸兔把上元夜的一缕灯影折进信筒，随风飘向退潮后的灯塔湾。',
    unlockHint: '在长安集齐至少 1 张明信片与 1 件风物后可寄出。',
  },
  harbor_to_chongqing: {
    id: 'harbor_to_chongqing',
    from: 'harbor',
    to: 'chongqing',
    label: '寄一阵潮声到山城',
    beaconLabel: '共鸣来自港湾的潮声',
    message: '纸鸥衔起一片带着海盐味的羽毛，越过雾线落在两江口的索道旁。',
    unlockHint: '在港湾集齐至少 1 张明信片与 1 件风物后可寄出。',
  },
  chongqing_to_changan: {
    id: 'chongqing_to_changan',
    from: 'chongqing',
    to: 'changan',
    label: '寄一瓣山茶到长安',
    beaconLabel: '共鸣来自山城的山茶',
    message: '索道纸轿带回雨夜里落下的红山茶，轻轻停在长安中庭的月轮旁。',
    unlockHint: '在山城集齐至少 1 张明信片与 1 件风物后可寄出。',
  },
};

export const TOTAL_POSTCARDS = CHAPTER_ORDER.reduce((sum, id) => sum + CHAPTERS[id].stories.length, 0);
export const TOTAL_KEEPSAKES = CHAPTER_ORDER.reduce(
  (sum, id) => sum + CHAPTERS[id].keepsakes.length,
  0,
);

export function isChapterId(value: unknown): value is ChapterId {
  return value === 'changan' || value === 'harbor' || value === 'chongqing';
}

export function getChapter(id: ChapterId): ChapterConfig {
  return CHAPTERS[id];
}

export function isTokenForChapter(chapter: ChapterId, token: string): boolean {
  return Object.hasOwn(CHAPTERS[chapter].tokens, token);
}

export function isPlaceForChapter(chapter: ChapterId, place: string): boolean {
  return Object.hasOwn(CHAPTERS[chapter].places, place);
}

export function storyIndex(chapter: ChapterId, a: string, b: string): number {
  return CHAPTERS[chapter].stories.findIndex(
    ({ pair: [x, y] }) => (x === a && y === b) || (x === b && y === a),
  );
}

export function tokenLabel(chapter: ChapterId, token: string): string {
  return CHAPTERS[chapter].tokens[token] ?? token;
}

export function tokenHue(chapter: ChapterId, token: string): string {
  return CHAPTERS[chapter].tokenHues[token] ?? CHAPTERS[chapter].theme.auraWarm;
}

export function getKeepsakeSpec(chapter: ChapterId, id: string): KeepsakeSpec | undefined {
  return CHAPTERS[chapter].keepsakes.find((item) => item.id === id);
}

export function isEchoId(value: unknown): value is EchoId {
  return (
    value === 'changan_to_harbor' ||
    value === 'harbor_to_chongqing' ||
    value === 'chongqing_to_changan'
  );
}

export function getPlateGeometry(chapter: ChapterId): {
  width: number;
  height: number;
  flat_zones_0deg: Record<string, ZonePoint | ZoneRect>;
} {
  const plates = geometryManifest.plates as unknown as Record<
    string,
    { width: number; height: number; flat_zones_0deg: Record<string, ZonePoint | ZoneRect> } | undefined
  >;
  const key = CHAPTERS[chapter].plateKey;
  return plates[key] ?? plates['space-lanterns']!;
}

export function getZonePoint(chapter: ChapterId, key: string, fallback: ZonePoint): ZonePoint {
  const entry = getPlateGeometry(chapter).flat_zones_0deg[key];
  if (entry && typeof entry.x === 'number' && typeof entry.y === 'number') {
    return { x: entry.x, y: entry.y };
  }
  return fallback;
}

export function getZoneRect(chapter: ChapterId, key: string, fallback: ZoneRect): ZoneRect {
  const entry = getPlateGeometry(chapter).flat_zones_0deg[key] as Partial<ZoneRect> | undefined;
  if (
    entry &&
    typeof entry.x === 'number' &&
    typeof entry.y === 'number' &&
    typeof entry.w === 'number' &&
    typeof entry.h === 'number'
  ) {
    return { x: entry.x, y: entry.y, w: entry.w, h: entry.h };
  }
  return fallback;
}
