import * as React from "react";
import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";

import { Slot, type WithAsChild } from "@/components/animate-ui/primitives/animate/slot";
import { getStrictContext } from "@/lib/get-strict-context";

type Ripple = { id: number; x: number; y: number; extent: number };
type RippleButtonContextType = { ripples: Ripple[]; reducedMotion: boolean };
const [RippleButtonProvider, useRippleButton] = getStrictContext<RippleButtonContextType>("RippleButtonContext");

type RippleButtonProps = WithAsChild<HTMLMotionProps<"button"> & { hoverScale?: number; tapScale?: number }>;

const hoverQuery = "(hover: hover) and (pointer: fine)";
const pressSpring = { type: "spring", stiffness: 430, damping: 32, mass: 0.8 } as const;

function subscribeHoverCapability(notify: () => void) {
  const query = window.matchMedia(hoverQuery);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

function readHoverCapability() {
  return window.matchMedia(hoverQuery).matches;
}

function RippleButton({ ref, onClick, hoverScale = 1.008, tapScale = 0.988, asChild = false, style, whileTap, whileHover, transition, ...props }: RippleButtonProps) {
  const [ripples, setRipples] = React.useState<Ripple[]>([]);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const nextRippleId = React.useRef(0);
  const rippleTimers = React.useRef(new Map<number, number>());
  const reducedMotion = useReducedMotion() === true;
  const canHover = React.useSyncExternalStore(subscribeHoverCapability, readHoverCapability, () => false);
  React.useImperativeHandle(ref, () => buttonRef.current as HTMLButtonElement);

  React.useEffect(() => {
    const timers = rippleTimers.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const handleClick = React.useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect && !reducedMotion && !props.disabled) {
      // Keyboard activation has no pointer position. Begin in the centre rather
      // than letting a synthetic (0, 0) click place the ripple outside the button.
      const x = event.detail === 0 ? rect.width / 2 : Math.max(0, Math.min(rect.width, event.clientX - rect.left));
      const y = event.detail === 0 ? rect.height / 2 : Math.max(0, Math.min(rect.height, event.clientY - rect.top));
      const ripple = {
        id: ++nextRippleId.current,
        x,
        y,
        extent: Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y)) / 10,
      };
      // Rapid input never leaves an unbounded list of animations or timers.
      const timers = rippleTimers.current;
      if (timers.size >= 4) {
        const oldest = timers.keys().next().value;
        if (oldest !== undefined) {
          window.clearTimeout(timers.get(oldest));
          timers.delete(oldest);
        }
      }
      setRipples((current) => [...current, ripple].slice(-4));
      timers.set(ripple.id, window.setTimeout(() => {
        timers.delete(ripple.id);
        setRipples((current) => current.filter((item) => item.id !== ripple.id));
      }, 650));
    }
    onClick?.(event);
  }, [onClick, props.disabled, reducedMotion]);
  const Component = (asChild ? Slot : motion.button) as React.ElementType;
  return (
    <RippleButtonProvider value={{ ripples, reducedMotion }}>
      <Component
        {...props}
        ref={buttonRef}
        data-slot="ripple-button"
        onClick={handleClick}
        whileTap={reducedMotion || props.disabled ? undefined : whileTap ?? { scale: tapScale }}
        whileHover={reducedMotion || props.disabled || !canHover ? undefined : whileHover ?? { scale: hoverScale }}
        transition={transition ?? pressSpring}
        style={{ position: "relative", overflow: "hidden", ...style }}
      />
    </RippleButtonProvider>
  );
}

type RippleButtonRipplesProps = WithAsChild<HTMLMotionProps<"span"> & { color?: string; scale?: number }>;

function RippleButtonRipples({ color = "var(--ripple-button-ripple-color)", scale = 14, transition = { duration: 0.56, ease: [0.16, 1, 0.3, 1] }, asChild = false, style, ...props }: RippleButtonRipplesProps) {
  const { ripples, reducedMotion } = useRippleButton();
  const Component = (asChild ? Slot : motion.span) as React.ElementType;
  if (reducedMotion) return null;
  return ripples.map((ripple) => (
    <Component key={ripple.id} aria-hidden="true" initial={{ scale: 0, opacity: 0.32 }} animate={{ scale: Math.max(scale, ripple.extent), opacity: 0 }} transition={transition} style={{ position: "absolute", width: 20, height: 20, pointerEvents: "none", borderRadius: "50%", backgroundColor: color, top: ripple.y - 10, left: ripple.x - 10, ...style }} {...props} />
  ));
}

export { RippleButton, RippleButtonRipples, type RippleButtonProps, type RippleButtonRipplesProps };
