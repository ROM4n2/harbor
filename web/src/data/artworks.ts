import type { ArtworkItem } from '../types/content';

function makeSvgCover(bg: string, accent: string, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="${bg}"/><circle cx="580" cy="180" r="140" fill="${accent}" opacity="0.28"/><rect x="72" y="390" width="260" height="10" rx="5" fill="${accent}" opacity="0.65"/><text x="72" y="356" fill="#1f2937" font-family="sans-serif" font-size="34" font-weight="600">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const artworks: ArtworkItem[] = [
  {
    id: 'art-harbor-monogram',
    title: 'Harbor · 潮汐与灯塔品牌视觉系统',
    description:
      '围绕「港湾」意象建立的低饱和矿物色调品牌规范，包含几何字标、网页栅格节奏与卡片留白比例，兼顾作品展示与长时间阅读舒适度。',
    visibility: 'public',
    tags: ['品牌视觉', '字标设计', '色彩系统'],
    coverUrl: makeSvgCover('#f3efe6', '#c96f4b', 'Harbor Visual System'),
    category: '品牌视觉',
    year: 2026,
  },
  {
    id: 'art-editorial-grid',
    title: '策展式作品集排版与交互原型',
    description:
      '面向非技术创作者的极简三步发布流界面草图：拖拽上传、公开/私密分区切换与灯箱沉浸浏览，去除冗余后台表单噪音。',
    visibility: 'public',
    tags: ['UI/UX', '版式设计', '交互原型'],
    coverUrl: makeSvgCover('#eaeff2', '#3d6b7d', 'Editorial Grid UI'),
    category: '交互界面',
    year: 2026,
  },
  {
    id: 'art-frog-postcard-01',
    title: '晴雨驿站 · 旅行青蛙概念明信片',
    description:
      '两人共创养成游戏的早期美术气氛图探索：以柔和噪点质感与水彩边缘表现旅途中的微光时刻，为后续游戏场景提供色彩锚点。',
    visibility: 'public',
    tags: ['概念插画', '明信片', '色彩氛围'],
    coverUrl: makeSvgCover('#edf2ea', '#5c8364', 'Postcard Concept'),
    category: '插画探索',
    year: 2026,
  },
  {
    id: 'art-material-study',
    title: '纸张肌理与光影层级实验',
    description:
      '针对网页卡片投影与磨砂层次的轻量材质对照实验，探索纯 CSS 渐变与极少图形资源下的质感上限。',
    visibility: 'public',
    tags: ['材质实验', '视觉规范'],
    coverUrl: makeSvgCover('#f5eceb', '#9e5a63', 'Paper & Light Study'),
    category: '品牌视觉',
    year: 2025,
  },
];

export function filterPublicArtworks(items: readonly ArtworkItem[]): ArtworkItem[] {
  return items.filter((item) => item.visibility === 'public');
}
