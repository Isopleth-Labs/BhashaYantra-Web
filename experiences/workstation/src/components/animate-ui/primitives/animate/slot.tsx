import * as React from "react";
import { isMotionComponent, motion, type HTMLMotionProps } from "motion/react";

import { cn } from "@/lib/utils";

type AnyProps = Record<string, unknown>;
type DOMMotionProps<T extends HTMLElement = HTMLElement> = Omit<HTMLMotionProps<keyof HTMLElementTagNameMap>, "ref"> & { ref?: React.Ref<T> };
type WithAsChild<Base extends object> = (Base & { asChild: true; children: React.ReactElement }) | (Base & { asChild?: false | undefined });
type SlotProps<T extends HTMLElement = HTMLElement> = { children?: React.ReactElement } & DOMMotionProps<T>;

function mergeRefs<T>(...refs: (React.Ref<T> | undefined)[]): React.RefCallback<T> {
  return (node) => refs.forEach((ref) => {
    if (!ref) return;
    if (typeof ref === "function") ref(node);
    else (ref as React.RefObject<T | null>).current = node;
  });
}

function mergeProps<T extends HTMLElement>(childProps: AnyProps, slotProps: DOMMotionProps<T>): AnyProps {
  const merged: AnyProps = { ...childProps, ...slotProps };
  if (childProps.className || slotProps.className) merged.className = cn(childProps.className as string, slotProps.className as string);
  if (childProps.style || slotProps.style) merged.style = { ...(childProps.style as React.CSSProperties), ...(slotProps.style as React.CSSProperties) };
  return merged;
}

const motionComponents = new Map<React.ElementType, React.ElementType>();

function getMotionComponent(type: React.ElementType) {
  if (isMotionComponent(type)) return type;
  let component = motionComponents.get(type);
  if (!component) {
    component = motion.create(type);
    motionComponents.set(type, component);
  }
  return component;
}

function Slot<T extends HTMLElement = HTMLElement>({ children, ref, ...props }: SlotProps<T>) {
  if (!React.isValidElement(children)) return null;
  const Base = getMotionComponent(children.type as React.ElementType);
  const { ref: childRef, ...childProps } = children.props as AnyProps;
  return React.createElement(Base, { ...mergeProps(childProps, props), ref: mergeRefs(childRef as React.Ref<T>, ref) });
}

export { Slot, type AnyProps, type DOMMotionProps, type SlotProps, type WithAsChild };
