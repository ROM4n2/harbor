import { ArrowUpRight, Compass, Palette, Terminal } from 'lucide-react';
import { Link } from 'react-router';
import { profile } from '@/data/profile';
import { Button } from '@/shared/ui/button';

export function PortalPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Compass className="h-5 w-5 text-sky-400" />
            <span className="font-semibold tracking-tight text-white">Harbor · 港湾</span>
          </div>
          <nav className="flex items-center gap-4 text-sm text-slate-300">
            <Link to="/cv" className="transition hover:text-white">
              求职简历 / CV
            </Link>
            <a
              href="https://art.xn--my-qc1d4t.world"
              className="transition hover:text-white"
            >
              art. 作品集
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-12 px-6 py-16">
        <section className="space-y-5">
          <p className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-300">
            <Terminal className="h-3.5 w-3.5" />
            Harbor 统一入口 · 静态直出零后端依赖
          </p>
          <h1 className="max-w-3xl text-3xl font-bold tracking-tight text-white sm:text-4xl">
            {profile.name} 与共创数字港湾
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-slate-300">
            面向工程求职与视觉作品展示的双入口导航页：技术履历与架构复盘独立承载于 `/cv`，设计作品集独立运行于 `art.` 子域。
          </p>
        </section>

        <section className="grid gap-6 md:grid-cols-2">
          <article className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
            <div className="space-y-2">
              <p className="text-xs font-medium text-sky-400">主域子路径 · 100% 职业纯净</p>
              <h2 className="text-xl font-semibold text-white">工程师简历与项目架构 (/cv)</h2>
              <p className="text-sm leading-relaxed text-slate-300">
                {profile.headline}。查看完整技术能力矩阵与核心项目系统架构细节。
              </p>
            </div>
            <div className="mt-6">
              <Button asChild variant="secondary">
                <Link to="/cv">
                  进入求职简历 / CV
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>
          </article>

          <article className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
            <div className="space-y-2">
              <p className="text-xs font-medium text-amber-400">独立子域 · 实时公开画廊</p>
              <h2 className="text-xl font-semibold text-white">Harbor Studio · 公开设计作品集 (art.)</h2>
              <p className="text-sm leading-relaxed text-slate-300">
                独立视觉设计、交互原型与插画探索公开作品展示区，由后端 WebP 管线实时驱动。
              </p>
            </div>
            <div className="mt-6">
              <Button asChild variant="secondary">
                <a href="https://art.xn--my-qc1d4t.world">
                  <Palette className="h-4 w-4" />
                  访问 art. 作品集
                  <ArrowUpRight className="h-4 w-4" />
                </a>
              </Button>
            </div>
          </article>
        </section>
      </main>
    </div>
  );
}
