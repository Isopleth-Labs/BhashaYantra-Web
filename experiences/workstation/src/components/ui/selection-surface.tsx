import { useId, type ReactNode } from "react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";

/** A single surface travels between the actual selected controls. The controls
 * retain native focus/pressed semantics; the surface never intercepts input. */
export function SelectionGroup({ children }: { readonly children: ReactNode }) {
  const id = useId();
  return <LayoutGroup id={id}>{children}</LayoutGroup>;
}

export function SelectionSurface({ id, className = "" }: {
  readonly id: string;
  readonly className?: string;
}) {
  const reducedMotion = useReducedMotion();
  const classes = `selection-surface ${className}`;
  if (reducedMotion) return <i className={classes} aria-hidden="true" />;
  return <motion.i
    className={classes}
    aria-hidden="true"
    layoutId={id}
    initial={false}
    transition={{ type: "spring", stiffness: 430, damping: 38, mass: .85 }}
  />;
}
