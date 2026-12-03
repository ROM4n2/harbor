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
        <DialogContent>
          <DialogHeader className="border-b border-ash pb-4">
            <div className="space-y-1.5">
              <DialogTitle>{project.title}</DialogTitle>
              <p className="font-mono text-xs font-medium tracking-[0.06em] text-cobalt-run">
                {project.role} · {project.period}
              </p>
              <DialogDescription className="sr-only">{project.summary}</DialogDescription>
            </div>
            <DialogClose
              aria-label="关闭"
              className="rounded-md border border-kiln-slate bg-shelf p-2 text-glassy-sapphire transition-colors duration-150 hover:border-cobalt-run hover:bg-drip-ghost"
            >
              <X className="h-4 w-4" />
            </DialogClose>
          </DialogHeader>

          <div className="mt-5 space-y-6 text-[15px] leading-[1.72] text-glassy-sapphire">
            <section className="space-y-2">
              <h3 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.08em] text-cobalt-run">
                <Layers className="h-4 w-4" />
                系统架构与数据流
              </h3>
              <p className="rounded-md border border-ash bg-shelf p-4 text-sm leading-relaxed text-glassy-sapphire">
                {project.architecture}
              </p>
            </section>

            <section className="space-y-2.5">
              <h3 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.08em] text-cobalt-run">
                <CheckCircle2 className="h-4 w-4" />
                工程难点与实现细节
              </h3>
              <ul className="space-y-2 text-sm leading-relaxed">
                {project.highlights.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-[1px] bg-cobalt-run" />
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
                {project.metrics.map((metric) => (
                  <span
                    key={metric}
                    className="rounded-sm bg-drip-ghost px-2.5 py-1 font-mono text-xs font-medium text-glassy-sapphire"
                  >
                    {metric}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {project.techStack.map((tech) => (
                  <span
                    key={tech}
                    className="rounded-sm border border-ash bg-shelf px-2.5 py-1 font-mono text-xs text-kiln-slate"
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
