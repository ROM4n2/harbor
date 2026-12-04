import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/shared/lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogPortal = DialogPrimitive.Portal;
export const DialogClose = DialogPrimitive.Close;

interface DialogOverlayProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay> {
  tone?: 'cobalt' | 'neutral';
}

export const DialogOverlay = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Overlay>,
  DialogOverlayProps
>(({ className, tone = 'cobalt', ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      'harbor-overlay fixed inset-0 z-50 rounded-none',
      tone === 'neutral' ? 'bg-lightbox-bg/92' : 'bg-glassy-sapphire/65',
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

interface DialogContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  tone?: 'cobalt' | 'neutral';
  layout?: 'modal' | 'drawer';
}

export const DialogContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, tone = 'cobalt', layout = 'modal', ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay tone={tone} />
    <div
      className={cn(
        'fixed inset-0 z-50 flex',
        layout === 'drawer'
          ? 'items-stretch justify-end p-0'
          : 'items-center justify-center p-4',
      )}
    >
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          'rounded-none focus:outline-none',
          layout === 'drawer'
            ? 'harbor-drawer h-full w-full max-w-2xl overflow-y-auto border-l p-6 sm:p-8'
            : 'harbor-modal max-h-[92vh] w-full max-w-2xl overflow-y-auto border p-6',
          tone === 'neutral'
            ? 'border-pure-mat/20 bg-lightbox-bg text-pure-mat'
            : 'border-cobalt-run bg-ceramic-paper text-glassy-sapphire',
          className,
        )}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </div>
  </DialogPortal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName;

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex items-start justify-between gap-4', className)}
      {...props}
    />
  );
}

export const DialogTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      'font-display text-2xl font-bold leading-snug tracking-[-0.01em] text-glassy-sapphire',
      className,
    )}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

export const DialogDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-[15px] leading-[1.72] text-kiln-slate', className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;
