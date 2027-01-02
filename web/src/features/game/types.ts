export type ChapterId = 'changan' | 'harbor' | 'chongqing';

export type ChanganToken = 'moon' | 'fish' | 'flower';
export type HarborToken = 'beacon' | 'shell' | 'sail';
export type ChongqingToken = 'tram' | 'camellia' | 'bridge';
export type TokenId = ChanganToken | HarborToken | ChongqingToken;

export type ChanganPlace = 'hall' | 'moon' | 'tower';
export type HarborPlace = 'lighthouse' | 'pier' | 'boathouse';
export type ChongqingPlace = 'cableway' | 'stilthouse' | 'bridge';
export type PlaceId = ChanganPlace | HarborPlace | ChongqingPlace;

export type EchoId = 'changan_to_harbor' | 'harbor_to_chongqing' | 'chongqing_to_changan';
export type Role = 'owner' | 'partner';
export type CourierMotion = 'leap' | 'glide' | 'cable';
export type GamePhase = 'ready' | 'waiting' | 'traveling' | 'returned';
export type GameActionSound = 'light' | 'seek' | 'keepsake' | 'echo' | 'collect';

export interface PostcardSpec<T extends string = string> {
  readonly id: string;
  readonly pair: readonly [T, T];
  readonly title: string;
  readonly body: string;
  readonly image: string;
}

export interface KeepsakeSpec {
  readonly id: string;
  readonly chapter: ChapterId;
  readonly name: string;
  readonly hint: string;
  readonly description: string;
  readonly requiresPostcard: boolean;
}

export interface EchoSpec {
  readonly id: EchoId;
  readonly from: ChapterId;
  readonly to: ChapterId;
  readonly label: string;
  readonly beaconLabel: string;
  readonly message: string;
  readonly unlockHint: string;
}

export interface ChapterTheme {
  readonly backdrop: string;
  readonly auraWarm: string;
  readonly auraAmber: string;
  readonly auraVermilion: string;
  readonly cutStroke: string;
  readonly starFill: string;
  readonly starStroke: string;
  readonly beaconColor: string;
  readonly routeColor: string;
}

export interface ChapterConfig<T extends string = string, P extends string = string> {
  readonly id: ChapterId;
  readonly plateKey: 'space-lanterns' | 'space-harbor' | 'space-chongqing';
  readonly shortName: string;
  readonly title: string;
  readonly subtitle: string;
  readonly scene: string;
  readonly courierName: string;
  readonly courierMotion: CourierMotion;
  readonly cover: string;
  readonly coverSubtitle: string;
  readonly openLabel: string;
  readonly alt: string;
  readonly traveling: string;
  readonly album: string;
  readonly albumHint: string;
  readonly travelersUrl: string;
  readonly outboundEcho: EchoId;
  readonly incomingEcho: EchoId;
  readonly readyHeadline: string;
  readonly partnerWaitingHeadline: string;
  readonly waitingHeadline: string;
  readonly returnedHeadline: string;
  readonly readyHint: string;
  readonly returnedHint: string;
  readonly threeStarsHint: string;
  readonly tokens: Readonly<Record<T, string>>;
  readonly tokenOrder: readonly T[];
  readonly tokenHues: Readonly<Record<T, string>>;
  readonly tokenGlows: Readonly<Record<T, string>>;
  readonly places: Readonly<Record<P, string>>;
  readonly placeOrder: readonly P[];
  readonly placeRiddles: Readonly<Record<P, string>>;
  readonly stories: readonly PostcardSpec<T>[];
  readonly keepsakes: readonly KeepsakeSpec[];
  readonly theme: ChapterTheme;
}

export interface AlbumCard {
  first_light: string;
  second_light: string;
  collected_at: string;
  copies: number;
  best: number;
  title?: string;
  body?: string;
}

export interface KeepsakeRecord {
  chapter: ChapterId;
  id: string;
  found_by_role: Role;
  found_round: number;
  found_at: string;
}

export interface EchoRecord {
  id: EchoId;
  from_chapter: ChapterId;
  to_chapter: ChapterId;
  sent_by_role: Role;
  sent_at: string;
  acknowledged_at?: string;
}

export interface Journey {
  round: number;
  chapter: ChapterId;
  phase: GamePhase;
  mine: string;
  other: string;
  serverTime: string;
  stars: number;
  clue?: string;
  departedAt?: string;
  returnsAt?: string;
  album: AlbumCard[];
  albums: Record<ChapterId, AlbumCard[]>;
  keepsakes: KeepsakeRecord[];
  echoes: EchoRecord[];
}

export type Snapshot = Journey & { sampled: number };

export type Move = { round: number; chapter: ChapterId } & (
  | { action: 'chapter' }
  | { action: 'light'; light: string }
  | { action: 'seek'; step: number; spot: string }
  | { action: 'collect' }
  | { action: 'keepsake'; keepsake: string }
  | { action: 'send_echo'; echo: EchoId }
  | { action: 'resonate'; echo: EchoId }
);

export interface ZonePoint {
  x: number;
  y: number;
}

export interface ZoneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
