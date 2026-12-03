import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router';
import { profile } from '@/data/profile';
import { projects } from '@/data/projects';
import { ProjectModal } from '@/features/portfolio/ProjectModal';
import type { ProjectItem } from '@/shared/types/content';
import { Button } from '@/shared/ui/button';

const SYSTEM_COORDS = [
  { metric: '443 SNI', detail: 'Nginx stream 四层无入侵分流' },
  { metric: 'GO + PG + REDIS', detail: '高可靠后端与限流底座' },
  { metric: '0 BACKEND DEP', detail: '求职页纯静态零故障直出' },
] as const;

function CvBrandDrip() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 132 12"
      className="mt-0.5 h-3 w-28 text-cobalt-run sm:w-32"
      fill="currentColor"
    >
      <path d="M0 1.5H132V3H125C123.3 3 122.6 4.2 122.6 6.5C122.6 8.5 121.6 11 120 11C118.4 11 117.4 8.5 117.4 6.5C117.4 4.2 116.7 3 115 3H0V1.5Z" />
    </svg>
  );
}

export function PortfolioPage() {
  const [selectedProject, setSelectedProject] = useState<ProjectItem | null>(null);

  return (
    <div className="kiln-shelf-surface min-h-screen text-glassy-sapphire">
      <header className="sticky top-0 z-30 border-b border-thin-flow bg-shelf/92 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-5 py-4 sm:px-6">
          <Link to="/" className="group flex shrink-0 flex-col">
            <div className="flex items-baseline gap-2">
              <span className="whitespace-nowrap font-display text-lg font-bold tracking-[0.02em] text-cobalt-run transition-colors duration-150 group-hover:text-glassy-sapphire sm:text-xl">
                {profile.name}
              </span>
              <span className="whitespace-nowrap font-mono text-xs tracking-[0.08em] text-kiln-slate">
                /CV
              </span>
            </div>
            <CvBrandDrip />
          </Link>

          <nav
            aria-label="简历页内导航"
            className="flex shrink-0 items-center gap-4 text-xs font-medium text-glassy-sapphire sm:gap-6 sm:text-sm"
          >
            <a
              href="#projects"
              className="whitespace-nowrap transition-colors duration-150 hover:text-cobalt-run hover:underline"
            >
              核心项目
            </a>
            <a
              href="#skills"
              className="whitespace-nowrap transition-colors duration-150 hover:text-cobalt-run hover:underline"
            >
              技术栈
            </a>
            <a
              href="#contact"
              className="whitespace-nowrap transition-colors duration-150 hover:text-cobalt-run hover:underline"
            >
              联系方式
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-16 px-5 py-10 sm:px-6 sm:py-14">
        <section className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.45fr)_minmax(270px,0.75fr)]">
          <div className="space-y-5">
            <h1 className="text-balance font-display text-[clamp(1.9rem,4vw,3rem)] font-bold leading-[1.15] tracking-[-0.015em] text-cobalt-run">
              {profile.headline}
            </h1>
            <p className="font-mono text-xs font-medium tracking-[0.06em] text-kiln-slate">
              {profile.location} · 静态直出求职在线简历
            </p>
            <p className="max-w-[65ch] text-[15px] leading-[1.72] text-glassy-sapphire">
              {profile.summary}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {profile.targetRoles.map((role) => (
                <span
                  key={role}
                  className="rounded-sm bg-drip-ghost px-3 py-1 font-mono text-xs font-medium text-glassy-sapphire"
                >
                  {role}
                </span>
              ))}
            </div>
          </div>

          <aside
            aria-label="核心工程坐标"
            className="rounded-md border border-thin-flow bg-ceramic-paper p-5"
          >
            <div className="divide-y divide-ash">
              {SYSTEM_COORDS.map((coord) => (
                <div key={coord.metric} className="py-3.5 first:pt-0 last:pb-0">
                  <p className="font-display text-lg font-bold tracking-[0.01em] text-cobalt-run">
                    {coord.metric}
                  </p>
                  <p className="mt-0.5 text-xs text-kiln-slate">{coord.detail}</p>
                </div>
              ))}
            </div>
          </aside>
        </section>

        <section id="projects" className="scroll-mt-24 space-y-6">
          <div className="border-b border-thin-flow pb-3.5">
            <h2 className="font-display text-[1.85rem] font-bold leading-tight tracking-[-0.01em] text-cobalt-run">
              核心工程项目
            </h2>
            <p className="mt-1.5 text-sm text-kiln-slate">
              点击任意项目标本即可在弹层中查阅系统架构、工程难点与量化结果
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {projects.map((project, index) => {
              const isFlagship = index === 0;
              if (isFlagship) {
                return (
                  <article
                    key={project.id}
                    className="grid gap-6 rounded-md border border-thin-flow bg-ceramic-paper p-6 transition-[border-color,transform] duration-150 ease-[var(--ease-kiln)] hover:-translate-y-[1px] hover:border-cobalt-run lg:col-span-2 lg:grid-cols-[minmax(0,1.35fr)_minmax(240px,0.85fr)]"
                  >
                    <div className="space-y-3">
                      <h3 className="text-xl font-semibold leading-snug text-glassy-sapphire">
                        {project.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                        <span className="rounded-sm bg-drip-ghost px-2 py-0.5 font-semibold tracking-[0.06em] text-glassy-sapphire">
                          CORE SYSTEM
                        </span>
                        <span className="text-kiln-slate">
                          {project.role} · {project.period}
                        </span>
                      </div>
                      <p className="max-w-[60ch] text-[15px] leading-[1.72] text-glassy-sapphire">
                        {project.summary}
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {project.techStack.map((tech) => (
                          <span
                            key={tech}
                            className="rounded-sm border border-ash bg-shelf px-2 py-0.5 font-mono text-xs text-kiln-slate"
                          >
                            {tech}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-col justify-between gap-5 border-t border-ash pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                      <div className="space-y-2">
                        <p className="font-mono text-xs font-semibold tracking-[0.08em] text-cobalt-run">
                          KEY METRICS
                        </p>
                        <ul className="space-y-2 text-sm text-glassy-sapphire">
                          {project.metrics.map((metric) => (
                            <li key={metric} className="flex items-start gap-2">
                              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-[1px] bg-cobalt-run" />
                              <span className="font-mono text-xs leading-relaxed">{metric}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <Button
                        onClick={() => setSelectedProject(project)}
                        aria-label={`查看架构细节：${project.title}`}
                        className="w-full sm:w-auto"
                      >
                        <span>查看架构细节</span>
                        <ArrowUpRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </article>
                );
              }

              return (
                <article
                  key={project.id}
                  className="flex flex-col justify-between rounded-md border border-ash bg-ceramic-paper p-6 transition-[border-color,transform] duration-150 ease-[var(--ease-kiln)] hover:-translate-y-[1px] hover:border-cobalt-run"
                >
                  <div className="space-y-3">
                    <h3 className="text-lg font-semibold leading-snug text-glassy-sapphire">
                      {project.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                      <span className="rounded-sm bg-drip-ghost px-2 py-0.5 font-semibold text-glassy-sapphire">
                        {project.period}
                      </span>
                      <span className="text-kiln-slate">{project.role}</span>
                    </div>
                    <p className="text-[15px] leading-[1.72] text-glassy-sapphire">
                      {project.summary}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {project.techStack.slice(0, 4).map((tech) => (
                        <span
                          key={tech}
                          className="rounded-sm border border-ash bg-shelf px-2 py-0.5 font-mono text-xs text-kiln-slate"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="mt-6 border-t border-ash pt-4">
                    <Button
                      variant="secondary"
                      onClick={() => setSelectedProject(project)}
                      aria-label={`查看架构细节：${project.title}`}
                      className="w-full justify-between"
                    >
                      <span>查看架构细节</span>
                      <ArrowUpRight className="h-4 w-4 text-cobalt-run" />
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section id="skills" className="scroll-mt-24 space-y-6">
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
                      <span className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-thin-flow" />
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
          className="scroll-mt-24 rounded-md border border-thin-flow bg-ceramic-paper p-6 sm:flex sm:items-center sm:justify-between sm:gap-6"
        >
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-bold leading-snug text-glassy-sapphire">
              欢迎面试沟通与技术交流
            </h2>
            <p className="text-sm text-kiln-slate">
              本站点运行于单机 Docker Compose + Nginx 443 SNI 分流架构之上（部分个人链接为上线前占位信息）
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-3 sm:mt-0">
            {profile.contacts.map((contact) => (
              <a
                key={contact.label}
                href={contact.href ?? '#'}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-cobalt-run bg-shelf px-4 py-2 font-mono text-xs font-medium text-glassy-sapphire transition-colors duration-150 hover:bg-drip-ghost"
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
