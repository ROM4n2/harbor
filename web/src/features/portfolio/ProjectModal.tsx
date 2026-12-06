import { useRef } from 'react';
import { CheckCircle2, Gauge, Layers, X } from 'lucide-react';
import type { ProjectItem } from '@/shared/types/content';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';

interface ProjectModalProps {
  project: ProjectItem | null;
  onClose: () => void;
}

export function ProjectModal({ project, onClose }: ProjectModalProps) {
  const lastProjectRef = useRef<ProjectItem | null>(project);
  if (project !== null) {
    lastProjectRef.current = project;
  }
  const activeProject = project ?? lastProjectRef.current;

  return (
    <Dialog open={Boolean(project)} onOpenChange={(open) => !open && onClose()}>
      {activeProject && (
        <DialogContent layout="drawer" tone="cobalt" className="max-w-2xl">
          <DialogHeader className="border-b border-ash pb-4">
            <div className="space-y-1.5">
              <p className="font-mono text-xs font-semibold tracking-[0.1em] text-cobalt-run uppercase">
                BERTH 01 · ARCHITECTURE SPEC
              </p>
              <DialogTitle>{activeProject.title}</DialogTitle>
              <p className="font-mono text-xs font-medium tracking-[0.06em] text-kiln-slate">
                {activeProject.role} · {activeProject.period}
              </p>
              <DialogDescription className="sr-only">{activeProject.summary}</DialogDescription>
            </div>
            <DialogClose
              aria-label="关闭"
              className="rounded-none border border-kiln-slate bg-shelf p-2 text-glassy-sapphire transition-colors duration-150 hover:border-cobalt-run hover:bg-drip-ghost"
            >
              <X className="h-4 w-4" />
            </DialogClose>
          </DialogHeader>

          <div className="mt-6 space-y-6 text-[15px] leading-[1.72] text-glassy-sapphire">
            <section className="space-y-2">
              <h3 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.08em] text-cobalt-run">
                <Layers className="h-4 w-4" />
                系统架构与数据流
              </h3>
              <p className="rounded-none border border-ash bg-shelf p-4 text-sm leading-relaxed text-glassy-sapphire">
                {activeProject.architecture}
              </p>
            </section>

            <section className="space-y-2.5">
              <h3 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.08em] text-cobalt-run">
                <CheckCircle2 className="h-4 w-4" />
                工程难点与实现细节
              </h3>
              <ul className="space-y-2.5 text-sm leading-relaxed">
                {activeProject.highlights.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-none bg-cobalt-run" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="space-y-3 border-t border-ash pt-4">
              <h3 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.08em] text-cobalt-run">
                <Gauge className="h-4 w-4" />
                量化指标与技术栈
              </h3>
              <div className="flex flex-wrap gap-2">
                {activeProject.metrics.map((metric) => (
                  <span
                    key={metric}
                    className="rounded-none border border-cobalt-run/35 bg-drip-ghost px-2.5 py-1 font-mono text-xs font-medium text-glassy-sapphire"
                  >
                    {metric}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeProject.techStack.map((tech) => (
                  <span
                    key={tech}
                    className="rounded-none border border-ash bg-shelf px-2.5 py-1 font-mono text-xs text-kiln-slate"
                  >
                    {tech}
                  </span>
                ))}
              </div>
            </section>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
