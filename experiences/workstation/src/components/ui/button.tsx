import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/primitives/buttons/ripple";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "app-button relative isolate inline-flex items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-lg text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default:
          "border border-[color-mix(in_srgb,var(--primary)_78%,black)] bg-[var(--primary)] text-white shadow-[0_1px_1px_rgb(15_23_42/12%),0_6px_18px_color-mix(in_srgb,var(--primary)_18%,transparent)] hover:bg-[var(--primary-hover)]",
        outline:
          "border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-muted)]",
        ghost:
          "text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)]",
        danger:
          "border border-[color-mix(in_srgb,var(--danger)_45%,var(--surface))] bg-[var(--surface)] text-[var(--danger)] hover:bg-[color-mix(in_srgb,var(--danger)_7%,var(--surface))]",
        success:
          "border border-[color-mix(in_srgb,var(--success)_50%,var(--surface))] bg-[var(--surface)] text-[var(--success)] hover:bg-[color-mix(in_srgb,var(--success)_7%,var(--surface))]",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-8 rounded-md px-3 text-xs",
        lg: "h-12 rounded-xl px-6 text-base",
        icon: "size-10 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, children, ...props }, ref) => {
    const rippleProps = props as Omit<React.ComponentProps<typeof RippleButton>, "asChild" | "children" | "className" | "hoverScale" | "ref" | "tapScale">;
    return (
      <RippleButton
        ref={ref}
        data-variant={variant ?? "default"}
        className={cn(buttonVariants({ variant, size, className }))}
        hoverScale={1.01}
        tapScale={0.98}
        {...rippleProps}
      >
        <RippleButtonRipples color="var(--button-ripple)" scale={17} />
        <span className="app-button-content">{children}</span>
      </RippleButton>
    );
  },
);

Button.displayName = "Button";

export { buttonVariants };
