import * as React from "react";
import { motion, type HTMLMotionProps } from "motion/react";

import { Slot, type WithAsChild } from "@/components/animate-ui/primitives/animate/slot";
import { useIsInView, type UseIsInViewOptions } from "@/hooks/use-is-in-view";

type FadeProps = WithAsChild<{
  children?: React.ReactNode;
  delay?: number;
  initialOpacity?: number;
  opacity?: number;
  ref?: React.Ref<HTMLElement>;
} & UseIsInViewOptions & HTMLMotionProps<"div">>;

function Fade({
  ref,
  transition = { duration: 0.7, ease: [0.22, 1, 0.36, 1] },
  delay = 0,
  inView = false,
  inViewMargin = "0px",
  inViewOnce = true,
  initialOpacity = 0,
  opacity = 1,
  asChild = false,
  ...props
}: FadeProps) {
  const { ref: localRef, isInView } = useIsInView(ref as React.Ref<HTMLElement>, { inView, inViewOnce, inViewMargin });
  const Component = (asChild ? Slot : motion.div) as React.ElementType;
  return (
    <Component
      ref={localRef as React.Ref<HTMLDivElement>}
      initial="hidden"
      animate={isInView ? "visible" : "hidden"}
      exit="hidden"
      variants={{ hidden: { opacity: initialOpacity, y: 9 }, visible: { opacity, y: 0 } }}
      transition={{ ...transition, delay: (transition?.delay ?? 0) + delay / 1000 }}
      {...props}
    />
  );
}

type FadeListProps = Omit<FadeProps, "children"> & { children: React.ReactElement | React.ReactElement[]; holdDelay?: number };

function Fades({ children, delay = 0, holdDelay = 0, ...props }: FadeListProps) {
  const array = React.Children.toArray(children) as React.ReactElement[];
  return <>{array.map((child, index) => <Fade key={child.key ?? index} delay={delay + index * holdDelay} {...props}>{child}</Fade>)}</>;
}

export { Fade, Fades, type FadeListProps, type FadeProps };
