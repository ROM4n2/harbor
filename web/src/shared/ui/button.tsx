import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/shared/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-stone-900 text-stone-50 hover:bg-stone-800',
        secondary: 'border border-slate-700 bg-slate-800/80 text-white hover:border-sky-400 hover:bg-sky-500/20',
        outline: 'border border-stone-300 bg-white text-stone-700 hover:border-stone-500 hover:text-stone-900',
        ghost: 'text-stone-600 hover:bg-stone-100 hover:text-stone-900',
        destructive: 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100',
      },
      size: {
        default: 'px-4 py-2',
        sm: 'rounded-lg px-3 py-1.5 text-xs',
        lg: 'px-5 py-2.5',
        icon: 'rounded-lg p-2',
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
