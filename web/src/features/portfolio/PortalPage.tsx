import { ArrowUpRight, Palette } from 'lucide-react';
import { Link } from 'react-router';
import cobaltGlazePlate from '@/assets/cobalt-glaze-plate.webp';
import { profile } from '@/data/profile';
import { Button } from '@/shared/ui/button';

const KILN_LEDGER = [
  { code: '443 SNI', label: '四层分流' },
  { code: '0 DEP', label: '静态 /cv' },
  { code: 'WEBP', label: '实时画廊' },
] as const;

const VESSEL_RULER = [
  { index: '01', route: 'APEX /', role: '统一门户 · 静态直出' },
  { index: '02', route: '/CV', role: '工程履历 · 职业纯净' },
  { index: '03', route: 'ART.', role: '公开画廊 · 实时 WebP' },
] as const;

function CobaltDripRule() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 148 14"
      className="mt-0.5 h-3.5 w-32 text-cobalt-run sm:w-36"
      fill="currentColor"
    >
      <path d="M0 1.75H148V3.5H140.2C138.2 3.5 137.4 4.8 137.4 7.4C137.4 9.7 136.3 12.6 134.5 12.6C132.7 12.6 131.6 9.7 131.6 7.4C131.6 4.8 130.8 3.5 128.8 3.5H0V1.75Z" />
    </svg>
  );
}

export function PortalPage() {
  const ownerShortName = profile.name.split('·')[0].trim();

  return (
    <div className="kiln-shelf-surface min-h-screen text-glassy-sapphire">
      <header className="sticky top-0 z-30 border-b border-thin-flow bg-shelf/92 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4 sm:px-6">
          <div className="flex shrink-0 flex-col">
            <div className="flex items-baseline gap-3">
              <span className="whitespace-nowrap font-display text-lg font-bold tracking-[0.03em] text-cobalt-run sm:text-xl">
                HARBOR · 港湾
              </span>
              <span className="hidden font-mono text-xs tracking-[0.08em] text-kiln-slate sm:inline">
                my小宇.world
              </span>
            </div>
            <CobaltDripRule />
          </div>

          <nav
            aria-label="主导航"
            className="flex shrink-0 items-center gap-4 text-xs font-medium text-glassy-sapphire sm:gap-6 sm:text-sm"
          >
            <Link
              to="/cv"
              className="whitespace-nowrap transition-colors duration-150 hover:text-cobalt-run hover:underline"
            >
              求职简历 / CV
            </Link>
            <a
              href="https://art.xn--my-qc1d4t.world"
              className="whitespace-nowrap transition-colors duration-150 hover:text-cobalt-run hover:underline"
            >
              art. 作品集
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-20 pt-10 sm:px-6 sm:pt-16">
        <section className="grid items-end gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(310px,0.85fr)]">
          <div className="space-y-5">
            <h1 className="text-balance font-display text-[clamp(2.35rem,5vw,3.75rem)] font-bold leading-[1.08] tracking-[-0.015em] text-cobalt-run">
              {ownerShortName} 与共创数字港湾
            </h1>
            <p className="max-w-[62ch] text-[15px] leading-[1.72] text-glassy-sapphire">
              面向工程求职与视觉作品展示的双入口导航页：技术履历与架构复盘独立承载于{' '}
              <span className="font-mono text-xs font-medium text-cobalt-run">/cv</span>
              ，设计作品集由后端 WebP 管线实时驱动于{' '}
              <span className="font-mono text-xs font-medium text-cobalt-run">art.</span> 子域。
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button asChild size="lg">
                <Link to="/cv">
                  进入求职简历 / CV
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button asChild variant="secondary" size="lg">
                <a href="https://art.xn--my-qc1d4t.world">
                  <Palette className="h-4 w-4 text-cobalt-run" />
                  访问 art. 作品集
                  <ArrowUpRight className="h-4 w-4" />
                </a>
              </Button>
            </div>
          </div>

          <aside
            aria-label="平台架构坐标"
            className="rounded-md border border-thin-flow bg-ceramic-paper px-5 py-4"
          >
            <div className="grid grid-cols-3 divide-x divide-ash">
              {KILN_LEDGER.map((item) => (
                <div key={item.code} className="px-3 first:pl-0 last:pr-0">
                  <p className="whitespace-nowrap font-display text-xl font-bold leading-none tracking-[-0.01em] text-cobalt-run">
                    {item.code}
                  </p>
                  <p className="mt-2 whitespace-nowrap font-mono text-xs leading-snug text-kiln-slate">
                    {item.label}
                  </p>
                </div>
              ))}
            </div>
          </aside>
        </section>

        <section aria-label="窑棚钴蓝流釉主视觉" className="mt-10 sm:mt-12">
          <figure className="space-y-4">
            <img
              src={cobaltGlazePlate}
              alt="素陶窑板上的三只低矮白瓷杯与高温钴蓝流釉"
              width={1152}
              height={496}
              className="mx-auto w-full max-w-4xl select-none object-contain [mask-image:radial-gradient(ellipse_92%_88%_at_50%_50%,black_68%,transparent_100%)]"
            />
            <figcaption className="grid gap-3 border-t border-ash pt-3.5 sm:grid-cols-3">
              {VESSEL_RULER.map((slot) => (
                <div key={slot.index} className="flex items-baseline justify-between gap-2 sm:block">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-xs font-semibold text-cobalt-run">
                      {slot.index}
                    </span>
                    <span className="font-mono text-xs font-medium tracking-[0.08em] text-glassy-sapphire">
                      {slot.route}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-kiln-slate sm:mt-1">{slot.role}</p>
                </div>
              ))}
            </figcaption>
          </figure>
        </section>

        <section
          aria-label="双域边界导览"
          className="mt-14 grid gap-8 border-t border-thin-flow pt-10 lg:grid-cols-[1.3fr_1fr]"
        >
          <article className="flex flex-col justify-between rounded-md border border-thin-flow bg-ceramic-paper p-6 transition-[border-color,transform] duration-150 ease-[var(--ease-kiln)] hover:-translate-y-[1px] hover:border-cobalt-run">
            <div className="space-y-3">
              <h2 className="font-display text-2xl font-bold leading-tight tracking-[-0.01em] text-glassy-sapphire">
                工程师简历与项目架构 (/cv)
              </h2>
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <span className="rounded-sm bg-drip-ghost px-2 py-0.5 font-semibold tracking-[0.06em] text-glassy-sapphire">
                  STATIC · 0 BACKEND
                </span>
                <span className="text-kiln-slate">主域子路径 · 100% 职业纯净</span>
              </div>
              <p className="max-w-[58ch] text-[15px] leading-[1.72] text-glassy-sapphire">
                {profile.headline}。完整展示技术能力矩阵、443 SNI 边缘分流与核心工程项目架构复盘。
              </p>
            </div>
            <div className="mt-6 border-t border-ash pt-4">
              <Link
                to="/cv"
                className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-[0.06em] text-cobalt-run transition-colors duration-150 hover:text-glassy-sapphire hover:underline"
              >
                打开 /cv 履历与架构标本
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </article>

          <article className="flex flex-col justify-between border-t border-ash pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-1">
            <div className="space-y-3">
              <h2 className="font-display text-2xl font-bold leading-tight tracking-[-0.01em] text-glassy-sapphire">
                Harbor Studio · 公开设计画廊 (art.)
              </h2>
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <span className="rounded-sm border border-ash bg-ceramic-paper px-2 py-0.5 font-semibold tracking-[0.06em] text-cobalt-run">
                  LIVE WEBP
                </span>
                <span className="text-kiln-slate">独立子域 · 中性卡纸展墙</span>
              </div>
              <p className="max-w-[54ch] text-[15px] leading-[1.72] text-glassy-sapphire">
                独立视觉设计、交互原型与概念插画公开展示区。所有画作呈现于无色偏中性展纸之上，由 Go WebP 管线实时供给。
              </p>
            </div>
            <div className="mt-6 border-t border-ash pt-4">
              <a
                href="https://art.xn--my-qc1d4t.world"
                className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-[0.06em] text-cobalt-run transition-colors duration-150 hover:text-glassy-sapphire hover:underline"
              >
                前往 Harbor Studio 展厅
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </article>
        </section>
      </main>
    </div>
  );
}
