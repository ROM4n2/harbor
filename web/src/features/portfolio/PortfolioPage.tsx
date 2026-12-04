import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUpRight, Printer } from 'lucide-react';
import { profile } from '@/data/profile';
import { projects } from '@/data/projects';
import { ConsoleTopologySvg } from '@/features/portfolio/ConsoleTopologySvg';
import { ProjectModal } from '@/features/portfolio/ProjectModal';
import { cn } from '@/shared/lib/utils';
import { HarborTopBar } from '@/shared/stage/HarborTopBar';
import { useHarborTransition } from '@/shared/stage/TransitionContext';
import { ViewportStage, type DebugQuad, type StageMetrics } from '@/shared/stage/ViewportStage';
import { geometryManifest } from '@/shared/stage/geometry';
import { computeHomographyMatrix3d, denormalizeCorners } from '@/shared/stage/homography';
import type { ProjectItem } from '@/shared/types/content';
import { Button } from '@/shared/ui/button';

type BayKey = 'p01' | 'p02' | 'p03';

interface BayDefinition {
  key: BayKey;
  code: string;
  shortTitle: string;
  manifestKey: 'p01_left_bay' | 'p02_center_bay' | 'p03_right_bay';
  index: 0 | 1 | 2;
  project: ProjectItem;
}

const BAY_SHORT_TITLES = [
  '443 SNI 边缘分流',
  'Agent 任务编排底座',
  '云防异常流量网关',
] as const;

const SYSTEM_COORDS = [
  { metric: '443 SNI', detail: 'Nginx stream 四层无入侵分流' },
  { metric: 'GO + PG + REDIS', detail: '高可靠后端与限流底座' },
  { metric: '0 BACKEND DEP', detail: '求职页纯静态零故障直出' },
] as const;

function useIsCompactViewport(): boolean {
  const [compact, setCompact] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(max-width: 767px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (event: MediaQueryListEvent) => setCompact(event.matches);
    setCompact(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return compact;
}

export function PortfolioPage() {
  const isCompact = useIsCompactViewport();
  const [activeBay, setActiveBay] = useState<BayKey>('p01');
  const [selectedProject, setSelectedProject] = useState<ProjectItem | null>(null);
  const { lensDiveStyle } = useHarborTransition();

  const plate = geometryManifest.plates['cv-desktop'];

  const bays: BayDefinition[] = [
    {
      key: 'p01',
      code: 'P01',
      shortTitle: BAY_SHORT_TITLES[0],
      manifestKey: 'p01_left_bay',
      index: 0,
      project: projects[0],
    },
    {
      key: 'p02',
      code: 'P02',
      shortTitle: BAY_SHORT_TITLES[1],
      manifestKey: 'p02_center_bay',
      index: 1,
      project: projects[1],
    },
    {
      key: 'p03',
      code: 'P03',
      shortTitle: BAY_SHORT_TITLES[2],
      manifestKey: 'p03_right_bay',
      index: 2,
      project: projects[2],
    },
  ];

  const activeBayDef = bays.find((b) => b.key === activeBay) ?? bays[0];
  const activeAnchor = plate.console_bays[activeBayDef.manifestKey].callout_anchor;

  const debugQuads: DebugQuad[] = bays.map((bay) => ({
    id: bay.key,
    corners: plate.console_bays[bay.manifestKey].corners,
    label: bay.code,
  }));

  const handlePrintPdf = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const renderConsoleStageOverlay = (metrics: StageMetrics) => {
    const screenSrc = { width: 420, height: 220 };
    const calloutTopY = 0.37;
    const anchorPxX = activeAnchor[0] * metrics.renderedW;
    const plaquePxY = calloutTopY * metrics.renderedH;

    return (
      <>
        {bays.map((bay) => {
          const spec = plate.console_bays[bay.manifestKey];
          const matrix = computeHomographyMatrix3d(
            screenSrc,
            denormalizeCorners(spec.corners, metrics.renderedW, metrics.renderedH),
          );
          if (!matrix) return null;
          const isActive = activeBay === bay.key;

          return (
            <button
              key={bay.key}
              type="button"
              data-console-bay={bay.key}
              aria-label={`${bay.code} ${bay.project.title} — 点击展开完整架构剖面`}
              onMouseEnter={() => setActiveBay(bay.key)}
              onFocus={() => setActiveBay(bay.key)}
              onClick={() => setSelectedProject(bay.project)}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: `${screenSrc.width}px`,
                height: `${screenSrc.height}px`,
                transformOrigin: '0 0',
                transform: matrix,
                animationDelay: `${bay.index * 90}ms`,
                transition: 'background-color 220ms var(--ease-cinema), border-color 220ms var(--ease-cinema)',
              }}
              className={cn(
                'harbor-screen-enter flex flex-col justify-between overflow-hidden rounded-none border p-3 text-left text-pure-mat focus-visible:outline-2 focus-visible:outline-pure-mat',
                isActive
                  ? 'border-pure-mat/80 bg-cobalt-run'
                  : 'border-thin-flow/45 bg-[#071538]/92 hover:border-pure-mat/70 hover:bg-cobalt-run/90',
              )}
            >
              <div className="flex items-baseline justify-between gap-2 border-b border-pure-mat/28 pb-1.5">
                <span className="truncate font-display text-xl font-bold tracking-[0.02em] text-pure-mat">
                  {bay.code} / {bay.shortTitle}
                </span>
                <span className="shrink-0 font-mono text-[10px] tracking-[0.08em] text-pure-mat/80">
                  {bay.project.period}
                </span>
              </div>

              <div className="grid flex-1 grid-cols-[92px_minmax(0,1fr)_92px] items-center gap-2 py-1.5">
                <div className="space-y-1 font-mono text-[9px] leading-tight text-pure-mat/85">
                  <p className="text-[8px] tracking-[0.08em] text-pure-mat/60">STACK</p>
                  {bay.project.techStack.slice(0, 4).map((tech) => (
                    <p key={tech} className="truncate">
                      ▸ {tech}
                    </p>
                  ))}
                </div>

                <div className="h-[118px] w-full">
                  <ConsoleTopologySvg bayIndex={bay.index} active={isActive} />
                </div>

                <div className="space-y-1.5 font-mono text-[9px] leading-tight text-pure-mat/85">
                  <p className="text-[8px] tracking-[0.08em] text-pure-mat/60">METRICS</p>
                  {bay.project.metrics.slice(0, 2).map((metric) => (
                    <p key={metric} className="line-clamp-2 border-l border-pure-mat/40 pl-1.5">
                      {metric}
                    </p>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-pure-mat/25 pt-1 font-mono text-[9px] tracking-[0.06em] text-pure-mat/80">
                <span>STATUS: VERIFIED STATIC</span>
                <span>INSPECT SPEC ↗</span>
              </div>
            </button>
          );
        })}

        {/* 0-degree flat floating callout plaque gliding smoothly on GPU transform (desktop) */}
        {!isCompact && (
          <button
            type="button"
            onClick={() => setSelectedProject(activeBayDef.project)}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              transform: `translate3d(${anchorPxX.toFixed(1)}px, ${plaquePxY.toFixed(1)}px, 0) translate(-12%, -100%)`,
              transition: metrics.reducedMotion
                ? 'none'
                : 'transform 380ms var(--ease-cinema), border-color 150ms var(--ease-kiln), background-color 150ms var(--ease-kiln), color 150ms var(--ease-kiln)',
            }}
            className="z-20 inline-flex items-center gap-2 rounded-none border border-pure-mat bg-pure-mat px-3.5 py-1.5 font-sans text-xs font-semibold tracking-[0.01em] text-ink-black hover:bg-cobalt-run hover:text-pure-mat focus-visible:outline-2 focus-visible:outline-cobalt-run"
          >
            <span key={activeBayDef.key} className="harbor-fade-enter inline-flex items-center gap-2">
              <span className="font-mono font-bold">{activeBayDef.code}</span>
              <span>{activeBayDef.shortTitle}</span>
              <span aria-hidden="true">·</span>
              <span>点击展开完整架构剖面</span>
              <span aria-hidden="true" className="font-mono">
                ↗
              </span>
            </span>
          </button>
        )}
      </>
    );
  };

  const renderConsoleSvgOverlay = (metrics: StageMetrics) => {
    if (isCompact) return null;
    const x = activeAnchor[0] * metrics.plateWidth;
    const yBottom = activeAnchor[1] * metrics.plateHeight;
    const yTop = 0.37 * metrics.plateHeight;

    return (
      <g
        data-callout-glide="true"
        style={{
          transform: `translateX(${x.toFixed(2)}px)`,
          transition: 'transform 380ms var(--ease-cinema)',
        }}
      >
        <line
          x1={0}
          y1={yBottom}
          x2={0}
          y2={yTop}
          stroke="#FFFFFF"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
        <rect x={-2.5} y={yBottom - 2.5} width="5" height="5" fill="#FFFFFF" />
      </g>
    );
  };

  return (
    <div
      data-cv-root="true"
      data-active-bay={activeBay}
      className="min-h-screen bg-shelf text-glassy-sapphire"
    >
      {/* First Viewport: BERTH 01 Tower Command Bridge (hidden in @media print) */}
      <section
        aria-label="BERTH 01 塔楼指挥桥三屏控制台"
        className="print-hidden relative overflow-hidden bg-ink-black text-pure-mat"
      >
        <div
          data-lens-stage="true"
          style={lensDiveStyle}
          className={cn(isCompact ? 'bg-ink-black' : 'relative h-dvh min-h-[600px]')}
        >
          <div className="harbor-lens-enter h-full w-full">
          {isCompact && (
            <HarborTopBar
              coordinate="31°N / BERTH 01 · TOWER DECK"
              activeRoute="cv"
              tone="cobalt"
              showSpaceLink={false}
              useApexRouter={true}
              className="border-b border-pure-mat/20 bg-ink-black"
            />
          )}

          <ViewportStage
            plateSrc={`/${plate.file}`}
            plateWidth={plate.width}
            plateHeight={plate.height}
            plateAlt="Harbor BERTH 01 塔楼指挥桥与海港俯瞰三屏操控台"
            backdropColor="#0B1E4D"
            mode={isCompact ? 'contain-width' : 'cover'}
            debugQuads={debugQuads}
            renderStageOverlay={renderConsoleStageOverlay}
            renderSvgOverlay={renderConsoleSvgOverlay}
          >
            {!isCompact && (
              <>
                <div className="pointer-events-none absolute inset-x-0 top-0 z-30 bg-ink-black/75">
                  <HarborTopBar
                    coordinate="31°N / BERTH 01 · TOWER DECK"
                    activeRoute="cv"
                    tone="cobalt"
                    showSpaceLink={false}
                    useApexRouter={true}
                  />
                </div>

                {/* Bottom Command Deck Bar */}
                <div className="harbor-dock-enter pointer-events-auto absolute inset-x-0 bottom-0 z-30 flex h-[68px] items-center justify-between border-t border-pure-mat/20 bg-ink-black/92 px-6">
                  <div className="flex items-center gap-6">
                    <span className="font-sans text-lg font-medium tracking-[0.02em] text-pure-mat">
                      <span className="font-mono font-semibold">BERTH 01</span> — 工程与架构
                    </span>
                    <a
                      href="#resume-full"
                      className="inline-flex items-center gap-1.5 font-mono text-xs tracking-[0.06em] text-pure-mat/75 transition-colors duration-150 hover:text-pure-mat"
                    >
                      <span>向下阅读完整履历</span>
                      <ArrowDown className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className="inline-flex items-center gap-2 rounded-none border border-pure-mat/30 bg-transparent px-4 py-2 font-sans text-base font-medium text-pure-mat transition-colors duration-150 hover:border-cobalt-run hover:bg-cobalt-run"
                  >
                    <span>下载 PDF</span>
                    <span aria-hidden="true" className="font-mono">
                      ↗
                    </span>
                  </button>
                </div>
              </>
            )}
          </ViewportStage>

          {/* Compact mobile quick-select console bay buttons (375px safe, zero clipping) */}
          {isCompact && (
            <div className="border-t border-pure-mat/20 bg-ink-black px-4 py-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="font-mono text-xs tracking-[0.06em] text-pure-mat/80">
                  BERTH 01 — 选择控制台项目
                </span>
                <button
                  type="button"
                  onClick={handlePrintPdf}
                  className="inline-flex items-center gap-1.5 rounded-none border border-pure-mat/40 px-3 py-1.5 font-mono text-xs font-medium text-pure-mat hover:border-cobalt-run hover:bg-cobalt-run"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>下载 PDF ↗</span>
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2">
                {bays.map((bay) => (
                  <button
                    key={bay.key}
                    type="button"
                    onClick={() => {
                      setActiveBay(bay.key);
                      setSelectedProject(bay.project);
                    }}
                    className={cn(
                      'flex items-center justify-between rounded-none border px-3.5 py-2.5 text-left text-sm transition-colors duration-150',
                      activeBay === bay.key
                        ? 'border-cobalt-run bg-cobalt-run text-pure-mat'
                        : 'border-pure-mat/25 bg-glassy-sapphire/50 text-pure-mat',
                    )}
                  >
                    <span className="font-medium">
                      <span className="mr-2 font-mono font-bold">{bay.code}</span>
                      {bay.shortTitle}
                    </span>
                    <ArrowUpRight className="h-4 w-4 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
          </div>
        </div>
      </section>

      {/* Below-the-Fold Full High-Readability Engineering Resume & @media print PDF Surface */}
      <main
        id="resume-full"
        className="print-surface mx-auto max-w-5xl space-y-14 px-5 py-12 sm:px-6 sm:py-16"
      >
        <section className="grid items-start gap-8 border-b border-thin-flow pb-10 lg:grid-cols-[minmax(0,1.45fr)_minmax(270px,0.75fr)]">
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-display text-2xl font-bold tracking-[0.02em] text-cobalt-run">
                {profile.name}
              </p>
              <span className="font-mono text-xs tracking-[0.08em] text-kiln-slate">
                {profile.location} · STATIC /CV
              </span>
            </div>
            <h1 className="text-balance font-display text-[clamp(1.85rem,3.6vw,2.75rem)] font-bold leading-[1.14] tracking-[-0.015em] text-glassy-sapphire">
              {profile.headline}
            </h1>
            <p className="max-w-[65ch] text-[15px] leading-[1.72] text-glassy-sapphire">
              {profile.summary}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {profile.targetRoles.map((role) => (
                <span
                  key={role}
                  className="rounded-none border border-cobalt-run/35 bg-drip-ghost px-3 py-1 font-mono text-xs font-medium text-glassy-sapphire"
                >
                  {role}
                </span>
              ))}
            </div>
          </div>

          <aside
            aria-label="核心工程坐标"
            className="print-surface rounded-none border border-thin-flow bg-ceramic-paper p-5"
          >
            <div className="divide-y divide-ash">
              {SYSTEM_COORDS.map((coord) => (
                <div key={coord.metric} className="py-3 first:pt-0 last:pb-0">
                  <p className="font-display text-lg font-bold tracking-[0.01em] text-cobalt-run">
                    {coord.metric}
                  </p>
                  <p className="mt-0.5 text-xs text-kiln-slate">{coord.detail}</p>
                </div>
              ))}
            </div>
          </aside>
        </section>

        <section id="projects" className="scroll-mt-16 space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-thin-flow pb-3.5">
            <div>
              <h2 className="font-display text-[1.85rem] font-bold leading-tight tracking-[-0.01em] text-cobalt-run">
                核心工程项目
              </h2>
              <p className="mt-1 text-sm text-kiln-slate">
                点击任意项目即可在 0° 平视抽屉中查阅完整系统架构、难点与量化结果
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handlePrintPdf}
              className="print-hidden"
            >
              <Printer className="h-3.5 w-3.5" />
              导出白底简历 PDF
            </Button>
          </div>

          <div className="grid gap-6">
            {projects.map((project, idx) => (
              <article
                key={project.id}
                className="print-surface grid gap-6 rounded-none border border-ash bg-ceramic-paper p-6 transition-colors duration-150 hover:border-cobalt-run lg:grid-cols-[minmax(0,1.4fr)_minmax(240px,0.8fr)]"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                    <span className="rounded-none bg-cobalt-run px-2 py-0.5 font-semibold tracking-[0.06em] text-pure-mat">
                      P0{idx + 1}
                    </span>
                    <span className="text-kiln-slate">
                      {project.role} · {project.period}
                    </span>
                  </div>
                  <h3 className="text-xl font-semibold leading-snug text-glassy-sapphire">
                    {project.title}
                  </h3>
                  <p className="max-w-[62ch] text-[15px] leading-[1.72] text-glassy-sapphire">
                    {project.summary}
                  </p>
                  {/* Full architecture & highlights printed cleanly in PDF mode */}
                  <div className="print-only hidden space-y-2 border-t border-ash pt-3 text-xs leading-relaxed">
                    <p>
                      <strong>架构与数据流：</strong>
                      {project.architecture}
                    </p>
                    <ul className="list-disc space-y-1 pl-4">
                      {project.highlights.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {project.techStack.map((tech) => (
                      <span
                        key={tech}
                        className="rounded-none border border-ash bg-shelf px-2 py-0.5 font-mono text-xs text-kiln-slate"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-5 border-t border-ash pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                  <div className="space-y-2">
                    <p className="font-mono text-xs font-semibold tracking-[0.08em] text-cobalt-run">
                      KEY METRICS
                    </p>
                    <ul className="space-y-2 text-sm text-glassy-sapphire">
                      {project.metrics.map((metric) => (
                        <li key={metric} className="flex items-start gap-2">
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-none bg-cobalt-run" />
                          <span className="font-mono text-xs leading-relaxed">{metric}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Button
                    variant={idx === 0 ? 'default' : 'secondary'}
                    onClick={() => setSelectedProject(project)}
                    aria-label={`查看架构细节：${project.title}`}
                    className="print-hidden w-full justify-between"
                  >
                    <span>展开 0° 架构详单</span>
                    <ArrowUpRight className="h-4 w-4" />
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section id="skills" className="scroll-mt-16 space-y-6">
          <h2 className="font-display text-[1.85rem] font-bold leading-tight tracking-[-0.01em] text-cobalt-run">
            技术能力矩阵
          </h2>
          <div className="grid divide-y divide-ash border-y border-thin-flow md:grid-cols-3 md:divide-x md:divide-y-0">
            {profile.skills.map((group) => (
              <div key={group.category} className="py-5 md:px-6 md:first:pl-0 md:last:pr-0">
                <h3 className="font-mono text-xs font-semibold tracking-[0.08em] text-cobalt-run">
                  {group.category}
                </h3>
                <ul className="mt-3 space-y-2 text-[15px] text-glassy-sapphire">
                  {group.items.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-none bg-cobalt-run" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section
          id="contact"
          className="print-surface scroll-mt-16 rounded-none border border-thin-flow bg-ceramic-paper p-6 sm:flex sm:items-center sm:justify-between sm:gap-6"
        >
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-bold leading-snug text-glassy-sapphire">
              欢迎面试沟通与技术交流
            </h2>
            <p className="text-sm text-kiln-slate">
              本页面纯静态零后端直出，运行于单机 Docker Compose + Nginx 443 SNI 分流架构
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-3 sm:mt-0">
            {profile.contacts.map((contact) => (
              <a
                key={contact.label}
                href={contact.href ?? '#'}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-none border border-cobalt-run bg-shelf px-4 py-2 font-mono text-xs font-medium text-glassy-sapphire transition-colors duration-150 hover:bg-drip-ghost"
              >
                <span>
                  {contact.label}: {contact.value}
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-cobalt-run" />
              </a>
            ))}
          </div>
        </section>
      </main>

      <ProjectModal project={selectedProject} onClose={() => setSelectedProject(null)} />
    </div>
  );
}
