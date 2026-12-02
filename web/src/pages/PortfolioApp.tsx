import { useState } from 'react';
import { ArrowUpRight, Code2, Cpu, ShieldCheck, Terminal } from 'lucide-react';
import { ProjectModal } from '../components/ProjectModal';
import { profile } from '../data/profile';
import { projects } from '../data/projects';
import type { ProjectItem } from '../types/content';

export function PortfolioApp() {
  const [selectedProject, setSelectedProject] = useState<ProjectItem | null>(null);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Terminal className="h-5 w-5 text-sky-400" />
            <span className="font-semibold tracking-tight text-white">{profile.name}</span>
          </div>
          <nav className="flex items-center gap-5 text-sm text-slate-300">
            <a href="#projects" className="transition hover:text-white">
              核心项目
            </a>
            <a href="#skills" className="transition hover:text-white">
              技术栈
            </a>
            <a href="#contact" className="transition hover:text-white">
              联系方式
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-16 px-6 py-12">
        <section className="space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{profile.location} · 求职在线简历</span>
          </div>
          <h1 className="max-w-3xl text-3xl font-bold tracking-tight text-white sm:text-4xl">
            {profile.headline}
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-slate-300">{profile.summary}</p>
          <div className="flex flex-wrap gap-2">
            {profile.targetRoles.map((role) => (
              <span
                key={role}
                className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200"
              >
                {role}
              </span>
            ))}
          </div>
        </section>

        <section id="projects" className="space-y-6">
          <div className="flex items-end justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-semibold text-white">
                <Cpu className="h-5 w-5 text-sky-400" />
                核心工程项目
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                点击任意项目卡片即可查看系统架构、核心难点与量化结果
              </p>
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => (
              <article
                key={project.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/70 p-5 transition hover:border-sky-500/50"
              >
                <div>
                  <p className="text-xs font-medium text-sky-400">
                    {project.role} · {project.period}
                  </p>
                  <h3 className="mt-2 text-lg font-semibold leading-snug text-white">
                    {project.title}
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-slate-300">{project.summary}</p>
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {project.techStack.slice(0, 4).map((tech) => (
                      <span
                        key={tech}
                        className="rounded border border-slate-800 bg-slate-950 px-2 py-0.5 text-xs text-slate-400"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedProject(project)}
                  aria-label={`查看架构细节：${project.title}`}
                  className="mt-5 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2 text-sm font-medium text-white transition hover:border-sky-400 hover:bg-sky-500/20"
                >
                  <span>查看架构细节</span>
                  <ArrowUpRight className="h-4 w-4" />
                </button>
              </article>
            ))}
          </div>
        </section>

        <section id="skills" className="space-y-6">
          <h2 className="flex items-center gap-2 text-xl font-semibold text-white">
            <Code2 className="h-5 w-5 text-sky-400" />
            技术能力矩阵
          </h2>
          <div className="grid gap-4 md:grid-cols-3">
            {profile.skills.map((group) => (
              <div
                key={group.category}
                className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5"
              >
                <h3 className="text-sm font-semibold text-sky-300">{group.category}</h3>
                <ul className="mt-3 space-y-1.5 text-sm text-slate-300">
                  {group.items.map((item) => (
                    <li key={item}>· {item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section
          id="contact"
          className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 sm:flex sm:items-center sm:justify-between"
        >
          <div>
            <h2 className="text-lg font-semibold text-white">欢迎面试沟通与技术交流</h2>
            <p className="mt-1 text-sm text-slate-400">
              本站点运行于单机 Docker Compose + Nginx 443 SNI 分流架构之上
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-3 sm:mt-0">
            {profile.contacts.map((contact) => (
              <a
                key={contact.label}
                href={contact.href ?? '#'}
                target="_blank"
                rel="noreferrer"
                className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-200 transition hover:border-sky-400 hover:text-white"
              >
                {contact.label}: {contact.value}
              </a>
            ))}
          </div>
        </section>
      </main>

      <ProjectModal project={selectedProject} onClose={() => setSelectedProject(null)} />
    </div>
  );
}
