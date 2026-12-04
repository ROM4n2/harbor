import type { Profile } from '@/shared/types/content';

export const profile: Profile = {
  name: 'Haoyu · 工程师作品集',
  headline: 'Agent 全栈 / 后端与云原生方向工程师 · 关注高可靠系统与工程效能',
  summary:
    '专注构建可验证、低延迟的全栈与分布式系统。习惯从真实业务约束出发做架构取舍，覆盖 Go 后端、PostgreSQL/Redis 数据底座、Nginx 边缘流量治理与容器化交付。',
  location: '中国 · 远程 / 现场均可',
  targetRoles: ['Agent 全栈开发', '后端 / 软件开发工程师', 'Android / 客户端开发', '云防安全研发'],
  skills: [
    {
      category: '后端与数据',
      items: ['Go (Gin / pgx / sqlc)', 'PostgreSQL', 'Redis', 'Python', 'REST / SSE'],
    },
    {
      category: '前端与移动端',
      items: ['React 19', 'TypeScript', 'Vite', 'Tailwind CSS', 'Android (Kotlin)'],
    },
    {
      category: '边缘与云原生',
      items: ['Nginx (stream SNI / X-Accel-Redirect)', 'Docker Compose', 'Kubernetes', 'Linux 网络'],
    },
  ],
  contacts: [
    { label: '主站域名', value: 'my小宇.world', href: 'https://xn--my-qc1d4t.world' },
    { label: 'GitHub', value: 'github.com/harbor-owner', href: 'https://github.com' },
  ],
};
