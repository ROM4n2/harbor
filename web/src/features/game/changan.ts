import { geometryManifest } from '@/shared/stage/geometry';

export const lights = { moon: '月白灯', fish: '锦鲤灯', flower: '牡丹灯' };
export type Light = keyof typeof lights;
export const places = { hall: '飞檐楼', moon: '月轮', tower: '大雁塔' };
export type Place = keyof typeof places;

export const hues = { moon: '#ffdd90', fish: '#74ded7', flower: '#ffa3ac' };

export const travelersAssetUrl = '/api/v1/game/assets/travelers';

// Presentation only: the server still owns round identity and unlocked pairs.
export const chapter = {
  id: 'changan',
  plate: geometryManifest.plates['space-lanterns'],
  title: '长安寄灯',
  subtitle: '夜游',
  scene: '长安 · 上元夜',
  cover: '長安寄燈',
  coverSubtitle: '上元夜遊圖',
  openLabel: '翻开上元夜游图',
  alt: '长安夜游纸景：月下双人、纸兔、花灯与大雁塔',
  traveling: '纸兔夜游长安',
  album: '长安来信',
  albumHint: '两盏灯，六种相遇。点开邮票，重读夜游明信片。',
} as const;

type Postcard = {
  pair: readonly [Light, Light];
  title: string;
  body: string;
  image: string;
};

// Generic fallback metadata only. Private artwork and copy are served by the
// authenticated API from /var/lib/harbor/media/private/game/changan/.
export const stories = [
  {
    pair: ['moon', 'moon'],
    title: '月白双灯',
    body: '夜游归来，纸兔衔回这一程的记号。',
    image: '/api/v1/game/assets/twins',
  },
  {
    pair: ['fish', 'fish'],
    title: '锦鲤双灯',
    body: '夜游归来，纸兔衔回这一程的记号。',
    image: '/api/v1/game/assets/carps',
  },
  {
    pair: ['flower', 'flower'],
    title: '牡丹双灯',
    body: '夜游归来，纸兔衔回这一程的记号。',
    image: '/api/v1/game/assets/bloom',
  },
  {
    pair: ['fish', 'moon'],
    title: '锦鲤月白',
    body: '夜游归来，纸兔衔回这一程的记号。',
    image: '/api/v1/game/assets/gate',
  },
  {
    pair: ['flower', 'moon'],
    title: '牡丹月白',
    body: '夜游归来，纸兔衔回这一程的记号。',
    image: '/api/v1/game/assets/scent',
  },
  {
    pair: ['fish', 'flower'],
    title: '锦鲤牡丹',
    body: '夜游归来，纸兔衔回这一程的记号。',
    image: '/api/v1/game/assets/tide',
  },
] as const satisfies readonly Postcard[];

export function storyIndex(a: Light, b: Light) {
  return stories.findIndex(({ pair: [x, y] }) => (x === a && y === b) || (x === b && y === a));
}
