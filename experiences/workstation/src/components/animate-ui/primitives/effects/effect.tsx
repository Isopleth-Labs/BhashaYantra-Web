import * as React from "react";
import { motion, type HTMLMotionProps, type Variant } from "motion/react";

import { Slot, type WithAsChild } from "@/components/animate-ui/primitives/animate/slot";
import { useIsInView, type UseIsInViewOptions } from "@/hooks/use-is-in-view";

type SlideDirection = "up" | "down" | "left" | "right";
type Slide = { direction?: SlideDirection; offset?: number };
type Fade = { initialOpacity?: number; opacity?: number };
type Zoom = { initialScale?: number; scale?: number };
type Blur = { initialBlur?: number; blur?: number };

type EffectProps = WithAsChild<{
  children?: React.ReactNode;
  delay?: number;
  blur?: Blur | boolean;
  slide?: Slide | boolean;
  fade?: Fade | boolean;
  zoom?: Zoom | boolean;
  ref?: React.Ref<HTMLElement>;
} & UseIsInViewOptions & HTMLMotionProps<"div">>;

function Effect({
  ref,
  transition = { type: "spring", stiffness: 200, damping: 20 },
  delay = 0,
  inView = false,
  inViewMargin = "0px",
  inViewOnce = true,
  blur = false,
  slide = false,
  fade = false,
  zoom = false,
  asChild = false,
  ...props
}: EffectProps) {
  const { ref: localRef, isInView } = useIsInView(ref as React.Ref<HTMLElement>, { inView, inViewOnce, inViewMargin });
  const hidden: Variant = {};
  const visible: Variant = {};

  if (slide) {
    const offset = typeof slide === "boolean" ? 100 : (slide.offset ?? 100);
    const direction = typeof slide === "boolean" ? "up" : (slide.direction ?? "up");
    const axis = direction === "up" || direction === "down" ? "y" : "x";
    hidden[axis] = direction === "right" || direction === "down" ? -offset : offset;
    visible[axis] = 0;
  }
  if (fade) {
    hidden.opacity = typeof fade === "boolean" ? 0 : (fade.initialOpacity ?? 0);
    visible.opacity = typeof fade === "boolean" ? 1 : (fade.opacity ?? 1);
  }
  if (zoom) {
    hidden.scale = typeof zoom === "boolean" ? 0.5 : (zoom.initialScale ?? 0.5);
    visible.scale = typeof zoom === "boolean" ? 1 : (zoom.scale ?? 1);
  }
  if (blur) {
    hidden.filter = `blur(${typeof blur === "boolean" ? 10 : (blur.initialBlur ?? 10)}px)`;
    visible.filter = `blur(${typeof blur === "boolean" ? 0 : (blur.blur ?? 0)}px)`;
  }

  const Component = (asChild ? Slot : motion.div) as React.ElementType;
  return (
    <Component
      ref={localRef as React.Ref<HTMLDivElement>}
      initial="hidden"
      animate={isInView ? "visible" : "hidden"}
      exit="hidden"
      variants={{ hidden, visible }}
      transition={{ ...transition, delay: (transition?.delay ?? 0) + delay / 1000 }}
      {...props}
    />
  );
}

type EffectsProps = Omit<EffectProps, "children"> & { children: React.ReactElement | React.ReactElement[]; holdDelay?: number };

function Effects({ children, delay = 0, holdDelay = 0, ...props }: EffectsProps) {
  const array = React.Children.toArray(children) as React.ReactElement[];
  return <>{array.map((child, index) => <Effect key={child.key ?? index} delay={delay + index * holdDelay} {...props}>{child}</Effect>)}</>;
}

export { Effect, Effects, type Blur, type EffectProps, type EffectsProps, type Fade, type Slide, type SlideDirection, type Zoom };
