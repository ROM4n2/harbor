import { requestJson } from '@/shared/api/harborApi';

import { lights, storyIndex, type Light, type Place } from './changan';

export type Move = { round: number } & (
  | { action: 'light'; light: Light }
  | { action: 'collect' }
  | { action: 'seek'; step: number; spot: Place }
);

export interface Journey {
  round: number;
  phase: 'ready' | 'waiting' | 'traveling' | 'returned';
  mine: Light | '';
  other: Light | '';
  serverTime: string;
  stars: number;
  clue?: string;
  departedAt?: string;
  returnsAt?: string;
  album: {
    first_light: Light;
    second_light: Light;
    collected_at: string;
    copies: number;
    best: number;
    title?: string;
    body?: string;
  }[];
}
export type Snapshot = Journey & { sampled: number };
export async function readJourney(signal?: AbortSignal, move?: Move): Promise<Snapshot> {
  const value = await requestJson<Journey>(
    '/api/v1/game',
    move
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(move),
        }
      : { signal },
  );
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
    ![value.mine, value.other].every((item) => item === '' || Object.hasOwn(lights, item)) ||
    (underway
      ? choices.length !== 2 || !(end > Date.parse(value.departedAt ?? ''))
      : value.phase === 'waiting'
        ? choices.length !== 1
        : value.phase !== 'ready' || choices.length !== 0) ||
    !Array.isArray(value.album) ||
    !value.album.every(
      (card) =>
        storyIndex(card.first_light, card.second_light) >= 0 &&
        Number.isFinite(Date.parse(card.collected_at)) &&
        card.copies > 0 &&
        Number.isInteger(card.best) &&
        card.best >= 0 &&
        card.best <= 3 &&
        (card.title === undefined || typeof card.title === 'string') &&
        (card.body === undefined || typeof card.body === 'string'),
    )
  ) {
    throw new Error('灯市存档格式异常，请重新读取');
  }
  return { ...value, sampled: performance.now() };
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
