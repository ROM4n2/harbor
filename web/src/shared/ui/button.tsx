import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/shared/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-none text-[15px] leading-snug transition-colors duration-150 ease-[var(--ease-kiln)] focus-visible:outline-2 focus-visible:outline-cobalt-run focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'border border-cobalt-run bg-cobalt-run font-semibold text-pure-mat hover:border-glassy-sapphire hover:bg-glassy-sapphire active:border-glassy-sapphire active:bg-glassy-sapphire',
        secondary:
          'border border-cobalt-run bg-shelf font-medium text-glassy-sapphire hover:bg-drip-ghost active:bg-drip-ghost',
        outline:
          'border border-kiln-slate bg-ceramic-paper font-medium text-glassy-sapphire hover:border-cobalt-run hover:bg-drip-ghost active:bg-drip-ghost',
        neutral:
          'border border-pure-mat/35 bg-ink-black font-medium text-pure-mat hover:border-pure-mat hover:bg-pure-mat hover:text-ink-black focus-visible:outline-pure-mat',
        ghost:
          'border border-transparent bg-transparent font-medium text-glassy-sapphire hover:bg-drip-ghost',
        destructive:
          'border border-oxide-border bg-oxide-alert-bg font-medium text-oxide-alert hover:bg-[#FFE4E8]',
      },
      size: {
        default: 'px-5 py-2.5',
        sm: 'px-3 py-1.5 text-xs',
        lg: 'px-6 py-3',
        icon: 'p-2',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type = 'button', ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : type}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
