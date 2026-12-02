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
  return (
    <Dialog open={Boolean(project)} onOpenChange={(open) => !open && onClose()}>
      {project && (
        <DialogContent className="border-slate-800 bg-slate-900 text-slate-100">
          <DialogHeader className="border-b border-slate-800 pb-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-sky-400">
                {project.role} · {project.period}
              </p>
              <DialogTitle className="mt-1 text-white">{project.title}</DialogTitle>
              <DialogDescription className="sr-only">{project.summary}</DialogDescription>
            </div>
            <DialogClose
              aria-label="关闭"
              className="rounded-lg border border-slate-700 p-2 text-slate-300 transition hover:border-slate-500 hover:text-white"
            >
              <X className="h-4 w-4" />
            </DialogClose>
          </DialogHeader>

          <div className="mt-5 space-y-5 text-sm leading-relaxed text-slate-300">
            <section>
              <h3 className="flex items-center gap-2 font-semibold text-white">
                <Layers className="h-4 w-4 text-sky-400" />
                系统架构与数据流
              </h3>
              <p className="mt-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-slate-200">
                {project.architecture}
              </p>
            </section>

            <section>
              <h3 className="flex items-center gap-2 font-semibold text-white">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                工程难点与实现细节
              </h3>
              <ul className="mt-2 space-y-2">
                {project.highlights.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h3 className="flex items-center gap-2 font-semibold text-white">
                <Gauge className="h-4 w-4 text-amber-400" />
                量化指标与技术栈
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {project.metrics.map((metric) => (
                  <span
                    key={metric}
                    className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300"
                  >
                    {metric}
                  </span>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {project.techStack.map((tech) => (
                  <span
                    key={tech}
                    className="rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs text-slate-300"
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
