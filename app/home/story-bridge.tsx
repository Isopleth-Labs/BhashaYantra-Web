'use client';

import { animate } from 'animejs';
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import styles from './story-bridge.module.css';

type SampleNode = {
  x: number;
  y: number;
  color: string;
  luminance: number;
  phase: number;
  mark: 0 | 1 | 2;
  wing: 0 | 1 | 2;
};

type ProgressProps = {
  progress: MotionValue<number>;
};

type Point = [number, number];

type FlightSample = {
  x: number;
  y: number;
  distance: number;
};

type WingStroke = {
  closure: number;
  cup: number;
  fling: number;
  flingProgress: number;
  thrust: number;
  support: number;
  glide: number;
  drop: number;
};

type WingMeshTriangle = [Point, Point, Point];

const SOURCE_SIZE = 360;
const SOURCE_CENTER = SOURCE_SIZE / 2;
// In canvas coordinates the source butterfly's thorax-to-head axis points
// slightly above +X. Subtracting this signed angle aligns its head with the
// forward route tangent instead of presenting the tail as the leading edge.
const SOURCE_FORWARD_ANGLE = -0.275;
const NEAR_WING_HINGE: Point = [207, 192];
const FAR_WING_HINGE: Point = [211, 186];
const NEAR_WING_POLYGON: Point[] = [
  [28, 8], [207, 8], [236, 166], [213, 226], [199, 352], [18, 352], [14, 176],
];
const FAR_WING_POLYGON: Point[] = [
  [174, 24], [348, 26], [348, 235], [222, 240], [198, 178],
];
const BODY_POLYGON: Point[] = [
  [190, 169], [226, 174], [344, 119], [354, 165], [250, 218], [247, 292], [204, 352], [164, 344], [184, 246], [176, 204],
];
const DESKTOP_FLIGHT_ANCHORS: Point[] = [
  [0.95, -0.08], [0.89, 0.16], [0.8, 0.28], [0.6, 0.29],
  [0.4, 0.26], [0.2, 0.36], [0.16, 0.52], [0.14, 0.44],
  [0.31, 0.7], [0.54, 0.81], [0.7, 0.72], [0.87, 1.02],
  [0.95, 1.2],
];
const MOBILE_FLIGHT_ANCHORS: Point[] = [
  [0.96, -0.12], [0.89, 0.04], [0.84, 0.12], [0.75, 0.17],
  [0.7, 0.2], [0.78, 0.25], [0.89, 0.36], [0.91, 0.54],
  [0.87, 0.72], [0.9, 0.9], [0.94, 1.12],
];
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const clamp = (value: number, minimum: number, maximum: number) => (
  Math.min(maximum, Math.max(minimum, value))
);
const angleDelta = (from: number, to: number) => Math.atan2(
  Math.sin(to - from),
  Math.cos(to - from),
);
const smooth = (value: number) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};

function curvePoint(t: number, anchors: Point[]) {
  const progress = clamp01(t);
  const finalIndex = anchors.length - 1;
  const scaled = progress * finalIndex;
  const index = Math.min(finalIndex - 1, Math.floor(scaled));
  const local = progress === 1 ? 1 : scaled - index;
  const p0 = anchors[Math.max(0, index - 1)];
  const p1 = anchors[index];
  const p2 = anchors[Math.min(finalIndex, index + 1)];
  const p3 = anchors[Math.min(finalIndex, index + 2)];

  const blend = (axis: number) => 0.5 * (
    2 * p1[axis]
    + (-p0[axis] + p2[axis]) * local
    + (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * local ** 2
    + (-p0[axis] + 3 * p1[axis] - 3 * p2[axis] + p3[axis]) * local ** 3
  );
  // Both axes are continuous. A small lift on the left and another before
  // the lower dive make this a flight around the scene, not a downward slide.
  return [blend(0), blend(1)] as Point;
}

function createFlightRoute(width: number, height: number) {
  const anchors = width < 760 ? MOBILE_FLIGHT_ANCHORS : DESKTOP_FLIGHT_ANCHORS;
  const steps = (anchors.length - 1) * 24;
  const route: FlightSample[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const [unitX, unitY] = curvePoint(index / steps, anchors);
    const x = unitX * width;
    const y = unitY * height;
    // Equal scroll intervals follow the authored beats, including the long
    // mobile hover above the word. Arc-length sampling rushed that pause.
    route.push({ x, y, distance: index / steps });
  }

  return route;
}

function flightPoint(t: number, route: FlightSample[]) {
  if (route.length < 2) return { x: 0, y: 0, tx: 1, ty: 0 };
  const targetDistance = clamp01(t) * route[route.length - 1].distance;
  let low = 1;
  let high = route.length - 1;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (route[middle].distance < targetDistance) low = middle + 1;
    else high = middle;
  }

  const index = low;
  const before = route[index - 1];
  const after = route[index];
  const span = Math.max(0.0001, after.distance - before.distance);
  const mix = clamp01((targetDistance - before.distance) / span);
  const tangentBefore = route[Math.max(0, index - 2)];
  const tangentAfter = route[Math.min(route.length - 1, index + 1)];

  return {
    x: before.x + (after.x - before.x) * mix,
    y: before.y + (after.y - before.y) * mix,
    tx: tangentAfter.x - tangentBefore.x,
    ty: tangentAfter.y - tangentBefore.y,
  };
}

function maskedPart(source: HTMLCanvasElement, polygon: Point[]) {
  const part = document.createElement('canvas');
  part.width = SOURCE_SIZE;
  part.height = SOURCE_SIZE;
  const context = part.getContext('2d');
  if (!context) return part;

  context.beginPath();
  polygon.forEach(([x, y], index) => {
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.closePath();
  context.clip();
  context.drawImage(source, 0, 0);
  return part;
}

function pointInPolygon([x, y]: Point, polygon: Point[]) {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const [currentX, currentY] = polygon[index];
    const [previousX, previousY] = polygon[previous];
    const crosses = (currentY > y) !== (previousY > y)
      && x < ((previousX - currentX) * (y - currentY)) / (previousY - currentY) + currentX;
    if (crosses) inside = !inside;
  }
  return inside;
}

function createWingMesh(
  polygon: Point[],
  columns: number,
  rows: number,
): WingMeshTriangle[] {
  const xs = polygon.map(([x]) => x);
  const ys = polygon.map(([, y]) => y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const cellWidth = (right - left) / columns;
  const cellHeight = (bottom - top) / rows;
  const triangles: WingMeshTriangle[] = [];

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x0 = left + column * cellWidth;
      const x1 = x0 + cellWidth;
      const y0 = top + row * cellHeight;
      const y1 = y0 + cellHeight;
      const center: Point = [(x0 + x1) / 2, (y0 + y1) / 2];
      const corners: Point[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      if (!pointInPolygon(center, polygon) && !corners.some((point) => pointInPolygon(point, polygon))) {
        continue;
      }
      triangles.push([corners[0], corners[1], corners[2]]);
      triangles.push([corners[0], corners[2], corners[3]]);
    }
  }

  return triangles;
}

function wingStroke(progress: number): WingStroke {
  const phase = ((progress % 1) + 1) % 1;
  const open = 0.055;
  const clap = 0.825;
  let closure = open;
  let cup = 0;
  let fling = 0;
  let flingProgress = 0;
  let support = 0;
  let glide = 0;
  let drop = 0;

  // One legible cycle: flexible cupping upstroke, brief clap, root-first
  // fling/downstroke, then a long open-wing glide with a soft gravity drop.
  if (phase < 0.22) {
    const stroke = smooth(phase / 0.22);
    closure = open + (clap - open) * stroke;
    cup = smooth(clamp01((phase - 0.035) / 0.185));
  } else if (phase < 0.29) {
    closure = clap;
    cup = 1;
  } else if (phase < 0.56) {
    flingProgress = smooth((phase - 0.29) / 0.27);
    fling = Math.sin(flingProgress * Math.PI);
    closure = clap + (open - clap) * flingProgress;
    cup = (1 - flingProgress) * 0.82;
    support = Math.sin(flingProgress * Math.PI);
  } else if (phase < 0.7) {
    const settle = (phase - 0.56) / 0.14;
    closure = open;
    support = Math.sin(settle * Math.PI) * 0.42;
  } else {
    const coast = (phase - 0.7) / 0.3;
    closure = open + Math.sin(coast * Math.PI) * 0.012;
    glide = Math.sin(coast * Math.PI);
    drop = Math.sin(coast * Math.PI);
  }

  const thrustWindow = clamp01((phase - 0.165) / 0.19);
  const thrust = phase >= 0.165 && phase <= 0.355
    ? Math.sin(thrustWindow * Math.PI) ** 1.35
    : 0;

  return { closure, cup, fling, flingProgress, thrust, support, glide, drop };
}

function projectFlexibleWingPoint(
  [x, y]: Point,
  hinge: Point,
  side: 1 | 2,
  stroke: WingStroke,
): Point {
  const axisX = 0.335;
  const axisY = 0.9422;
  const normalX = side === 1 ? -axisY : axisY;
  const normalY = side === 1 ? axisX : -axisX;
  const relativeX = x - hinge[0];
  const relativeY = y - hinge[1];
  const along = relativeX * axisX + relativeY * axisY;
  const outward = relativeX * normalX + relativeY * normalY;
  const span = clamp01(Math.max(0, outward) / (side === 1 ? 214 : 198));
  const chord = side === 1
    ? clamp01((along + 248) / 420)
    : clamp01((along + 190) / 350);

  let localClosure = stroke.closure;
  if (stroke.flingProgress > 0 && stroke.flingProgress < 1) {
    // The root separates first. The opening front then travels to the tip,
    // avoiding the rigid whole-sprite scaling that made the old flap unreal.
    const waveFront = 0.08 + stroke.flingProgress * 1.48;
    const opened = smooth(clamp01((waveFront - span * 0.72) / 0.64));
    localClosure = 0.825 + (0.055 - 0.825) * opened;
  }

  // During the upstroke the flexible rim lags behind the wing root, creating
  // a visible cup. A smaller travelling bend releases through the fling.
  const rimFlex = stroke.cup * span ** 1.42 * (0.68 + chord * 0.32);
  const travellingBend = stroke.fling
    * Math.sin(Math.PI * span)
    * Math.sin((stroke.flingProgress * 1.55 - span * 0.72) * Math.PI);
  localClosure = clamp01(localClosure - rimFlex * 0.19 + travellingBend * 0.055);
  const restingAngle = side === 1 ? -0.1 : -0.055;
  const foldAngle = restingAngle + localClosure * (side === 1 ? 1.19 : 1.12);
  const projectedOutward = outward * Math.cos(foldAngle);
  const depth = outward * Math.sin(foldAngle);
  const membraneBow = stroke.cup
    * Math.sin(Math.PI * span)
    * (0.58 + chord * 0.42)
    * 13;
  const flingRipple = travellingBend * 8;
  const flexibleAlong = along + (membraneBow + flingRipple) * (chord - 0.46) * 0.34;
  const flexibleDepth = depth + membraneBow + flingRipple;
  const depthX = side === 1 ? 0.085 : -0.055;
  const depthY = side === 1 ? -0.23 : -0.19;

  return [
    hinge[0] + flexibleAlong * axisX + projectedOutward * normalX + flexibleDepth * depthX,
    hinge[1] + flexibleAlong * axisY + projectedOutward * normalY + flexibleDepth * depthY,
  ];
}

function drawImageTriangle(
  context: CanvasRenderingContext2D,
  image: HTMLCanvasElement,
  source: WingMeshTriangle,
  destination: WingMeshTriangle,
) {
  const [[u0, v0], [u1, v1], [u2, v2]] = source;
  const [[x0, y0], [x1, y1], [x2, y2]] = destination;
  const determinant = u0 * (v1 - v2) + u1 * (v2 - v0) + u2 * (v0 - v1);
  if (Math.abs(determinant) < 0.0001) return;

  const a = (x0 * (v1 - v2) + x1 * (v2 - v0) + x2 * (v0 - v1)) / determinant;
  const c = (x0 * (u2 - u1) + x1 * (u0 - u2) + x2 * (u1 - u0)) / determinant;
  const e = (
    x0 * (u1 * v2 - u2 * v1)
    + x1 * (u2 * v0 - u0 * v2)
    + x2 * (u0 * v1 - u1 * v0)
  ) / determinant;
  const b = (y0 * (v1 - v2) + y1 * (v2 - v0) + y2 * (v0 - v1)) / determinant;
  const d = (y0 * (u2 - u1) + y1 * (u0 - u2) + y2 * (u1 - u0)) / determinant;
  const f = (
    y0 * (u1 * v2 - u2 * v1)
    + y1 * (u2 * v0 - u0 * v2)
    + y2 * (u0 * v1 - u1 * v0)
  ) / determinant;
  const centerX = (x0 + x1 + x2) / 3;
  const centerY = (y0 + y1 + y2) / 3;
  const expand = ([x, y]: Point): Point => {
    const distance = Math.max(0.001, Math.hypot(x - centerX, y - centerY));
    const amount = (distance + 0.5) / distance;
    return [centerX + (x - centerX) * amount, centerY + (y - centerY) * amount];
  };
  const clip = destination.map(expand) as WingMeshTriangle;

  context.save();
  context.beginPath();
  context.moveTo(clip[0][0], clip[0][1]);
  context.lineTo(clip[1][0], clip[1][1]);
  context.lineTo(clip[2][0], clip[2][1]);
  context.closePath();
  context.clip();
  context.transform(a, b, c, d, e, f);
  context.drawImage(image, 0, 0);
  context.restore();
}

function drawFlexibleWing(
  context: CanvasRenderingContext2D,
  image: HTMLCanvasElement,
  mesh: WingMeshTriangle[],
  hinge: Point,
  side: 1 | 2,
  stroke: WingStroke,
  opacity: number,
) {
  context.save();
  context.globalAlpha = opacity;
  context.filter = `brightness(${1 - stroke.closure * (side === 1 ? 0.07 : 0.13)}) saturate(${0.98 - stroke.closure * 0.055})`;
  context.imageSmoothingEnabled = true;
  for (const sourceTriangle of mesh) {
    const destinationTriangle = sourceTriangle.map((point) => {
      const [x, y] = projectFlexibleWingPoint(point, hinge, side, stroke);
      return [x - SOURCE_CENTER, y - SOURCE_CENTER] as Point;
    }) as WingMeshTriangle;
    drawImageTriangle(context, image, sourceTriangle, destinationTriangle);
  }
  context.restore();
}

function prepareButterfly(image: HTMLImageElement) {
  const cutout = document.createElement('canvas');
  cutout.width = SOURCE_SIZE;
  cutout.height = SOURCE_SIZE;
  const context = cutout.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D is required for the butterfly relay.');

  context.drawImage(image, 0, 0, SOURCE_SIZE, SOURCE_SIZE);
  const imageData = context.getImageData(0, 0, SOURCE_SIZE, SOURCE_SIZE);
  const pixels = imageData.data;

  for (let index = 0; index < pixels.length; index += 4) {
    const r = pixels[index];
    const g = pixels[index + 1];
    const b = pixels[index + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const saturation = max - min;
    const luminance = r * 0.299 + g * 0.587 + b * 0.114;
    const warmSubject = r - b > 24 && g - b > 7 && r > 76;
    const darkSubject = luminance < 78;
    const keep = warmSubject || darkSubject || (saturation > 34 && r > g && g >= b);

    if (!keep) pixels[index + 3] = 0;
  }
  context.clearRect(0, 0, SOURCE_SIZE, SOURCE_SIZE);
  context.putImageData(imageData, 0, 0);

  const filtered = context.getImageData(0, 0, SOURCE_SIZE, SOURCE_SIZE).data;
  const nodes: SampleNode[] = [];
  const step = 8;
  for (let y = step; y < SOURCE_SIZE - step; y += step) {
    for (let x = step; x < SOURCE_SIZE - step; x += step) {
      const offset = (y * SOURCE_SIZE + x) * 4;
      if (filtered[offset + 3] < 100) continue;

      const r = filtered[offset];
      const g = filtered[offset + 1];
      const b = filtered[offset + 2];
      const luminance = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      const key = x * 17 + y * 29;
      const isNearWing = x < 205 && pointInPolygon([x, y], NEAR_WING_POLYGON);
      const isFarWing = !isNearWing && y < 235 && pointInPolygon([x, y], FAR_WING_POLYGON);
      nodes.push({
        x: x - SOURCE_SIZE / 2,
        y: y - SOURCE_SIZE / 2,
        color: `${r}, ${g}, ${b}`,
        luminance,
        phase: (key % 97) / 96,
        mark: (key % 19 === 0 ? 2 : key % 7 === 0 ? 1 : 0) as 0 | 1 | 2,
        wing: isNearWing ? 1 : isFarWing ? 2 : 0,
      });
    }
  }

  const nearWing = maskedPart(cutout, NEAR_WING_POLYGON);
  const farWing = maskedPart(cutout, FAR_WING_POLYGON);
  const body = maskedPart(cutout, BODY_POLYGON);
  const nearMesh = createWingMesh(NEAR_WING_POLYGON, 6, 8);
  const farMesh = createWingMesh(FAR_WING_POLYGON, 6, 6);
  const glow = document.createElement('canvas');
  glow.width = SOURCE_SIZE;
  glow.height = SOURCE_SIZE;
  const glowContext = glow.getContext('2d');
  if (glowContext) {
    glowContext.filter = 'blur(16px) saturate(.65) brightness(1.08)';
    glowContext.drawImage(cutout, 0, 0);
  }

  return { cutout, glow, nearWing, farWing, nearMesh, farMesh, body, nodes };
}

function drawTrackedMark(
  context: CanvasRenderingContext2D,
  node: SampleNode,
  x: number,
  y: number,
  opacity: number,
  displayScale: number,
) {
  const emphasis = 0.72 + node.luminance * 0.7;
  const size = (node.mark === 2 ? 4.1 : node.mark === 1 ? 2.9 : 1.18) * displayScale * emphasis;
  context.strokeStyle = `rgba(${node.color}, ${opacity})`;
  context.fillStyle = `rgba(${node.color}, ${opacity})`;
  context.lineWidth = Math.max(0.55, displayScale * 0.82);

  if (node.mark === 0) {
    context.fillRect(x - size / 2, y - size / 2, size, size);
    return;
  }
  if (node.mark === 1) {
    context.beginPath();
    context.moveTo(x - size, y);
    context.lineTo(x + size, y);
    context.moveTo(x, y - size);
    context.lineTo(x, y + size);
    context.stroke();
    return;
  }
  context.strokeRect(x - size, y - size, size * 2, size * 2);
}

function ButterflyRelay({
  progress,
  pointerX,
  pointerY,
  pointerActive,
  reducedMotion,
}: ProgressProps & {
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
  pointerActive: MotionValue<number>;
  reducedMotion: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setPortalTarget(document.body));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current as HTMLCanvasElement;
    const bridgeTarget = document.getElementById('story-bridge');
    const productTarget = document.getElementById('product-journey');
    if (!canvas || !bridgeTarget) return;
    const activeBridge = bridgeTarget;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    if (!context) return;

    let width = 0;
    let height = 0;
    let frame = 0;
    let lastPaint = 0;
    let wingPhase = 0;
    let lastWingTime = 0;
    let flightHeading = 0;
    let headingReady = false;
    let flightRoute: FlightSample[] = [];
    let displayX = 0;
    let displayY = 0;
    let velocityX = 0;
    let velocityY = 0;
    let positionReady = false;
    let flightBank = 0;
    let lastFlight = 0;
    let scrollEnergy = 0;
    let pointerMotion = 0;
    let previousPointerX = 0;
    let previousPointerY = 0;
    let previousPointerTime = 0;
    let active = true;
    let inView = false;
    let bridgeVisible = false;
    let productVisible = false;
    let currentScene = -1;
    let lastWordLight = -1;
    let pointerIdleTimer = 0;
    let prepared: ReturnType<typeof prepareButterfly> | null = null;
    const source = new Image();
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const glide = { lateral: 0.5, vertical: 0.5 };
    const lateralGlide = reducedMotion ? null : animate(glide, {
      lateral: 1,
      duration: 5600,
      loop: true,
      alternate: true,
      ease: 'inOutSine',
      autoplay: false,
    });
    const verticalGlide = reducedMotion ? null : animate(glide, {
      vertical: 1,
      duration: 4100,
      loop: true,
      alternate: true,
      ease: 'inOutSine',
      autoplay: false,
    });

    function scheduleDraw() {
      if (!active || frame) return;
      frame = window.requestAnimationFrame(render);
    }

    function resize() {
      width = Math.max(1, Math.round(window.innerWidth));
      height = Math.max(1, Math.round(window.innerHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, width < 760 ? 1.5 : 1.75);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      flightRoute = createFlightRoute(width, height);
      positionReady = false;
      scheduleDraw();
    }

    function render(time: number) {
      frame = 0;
      if (!reducedMotion && time - lastPaint < 14) {
        if (inView) scheduleDraw();
        return;
      }
      lastPaint = time;
      context.clearRect(0, 0, width, height);
      if (!prepared || !prepared.nodes.length) {
        if (inView && !reducedMotion) scheduleDraw();
        return;
      }

      const raw = reducedMotion ? 0.96 : progress.get();
      const bridgeBounds = activeBridge.getBoundingClientRect();
      const inBridge = bridgeBounds.bottom > height * 0.08;
      const entrance = reducedMotion ? 1 : smooth((raw + 0.015) / 0.13);
      // Linear authored time keeps the upper sweep readable. A smoothstep
      // rushed the middle of the route and hid the approach above the word.
      const flight = reducedMotion ? 0.52 : clamp01((raw + 0.01) / 1.01);
      const materialize = reducedMotion ? 1 : smooth((raw + 0.01) / 0.14);
      const routePoint = flightPoint(flight, flightRoute);
      let point = routePoint;
      let actorAlpha = entrance * (1 - smooth((raw - 0.96) / 0.04));
      let chapterProgress = flight;
      let chapterIndex = -1;
      if (!inBridge && productTarget) {
        const bounds = productTarget.getBoundingClientRect();
        const local = clamp01((height - bounds.top) / Math.max(height, height + bounds.height));
        const orbit = local * Math.PI * 4.6;
        chapterIndex = 0;
        chapterProgress = local;
        point = {
          x: width * (0.82 + Math.sin(orbit) * 0.065),
          y: height * (0.27 + Math.sin(orbit * 0.73 + 1.1) * 0.085),
          tx: width * Math.cos(orbit) * 0.3,
          ty: height * Math.cos(orbit * 0.73 + 1.1) * 0.29,
        };
        actorAlpha = smooth((local - 0.01) / 0.08) * (1 - smooth((local - 0.94) / 0.055));
      }
      if (chapterIndex !== currentScene) {
        // Bridge and product film use different camera scales. Re-seed only at
        // their hidden handoff; product chapters themselves remain one flight.
        if (currentScene < 0 && chapterIndex >= 0) positionReady = false;
        headingReady = false;
        currentScene = chapterIndex;
      }
      const pointerUnitX = reducedMotion ? 0 : pointerX.get();
      const pointerUnitY = reducedMotion ? 0 : pointerY.get();
      const pointerPresence = reducedMotion ? 0 : pointerActive.get();
      const pointerCanvasX = (pointerUnitX * 0.5 + 0.5) * width;
      const pointerCanvasY = (pointerUnitY * 0.5 + 0.5) * height;
      const compact = width < 760;
      const baseSize = Math.min(width * (compact ? 0.34 : 0.185), compact ? 158 : 270);
      // A lens-like approach, retreat and final dive gives the same specimen
      // perceptible near/far distance without adding a second visual object.
      const flightScale = chapterIndex < 0
        ? 0.62
          + smooth((flight - 0.28) / 0.24) * 0.48
          - smooth((flight - 0.58) / 0.2) * 0.12
          + smooth((flight - 0.7) / 0.1) * 0.14
          - smooth((flight - 0.84) / 0.13) * 0.5
        : 0.95 + Math.sin(clamp01(chapterProgress - chapterIndex) * Math.PI) * 0.11;
      const displaySize = baseSize * flightScale * (chapterIndex < 0 ? 1 : width < 760 ? 0.31 : 0.29);
      const displayScale = displaySize / SOURCE_SIZE;
      const wingDelta = lastWingTime ? Math.min(38, time - lastWingTime) : 16;
      lastWingTime = time;
      const deltaSeconds = Math.min(0.034, Math.max(0.008, wingDelta / 1000));
      pointerMotion *= Math.exp(-deltaSeconds * 2.7);

      // Anime.js owns only the low-frequency living drift. Scroll still owns
      // the authored route; the spring and the wings read the combined body.
      const orbitX = reducedMotion ? 0 : (
        (glide.lateral - 0.75) * 1.55
        + Math.sin(time * 0.00072 + chapterProgress * 1.3) * 0.22
      ) * (compact ? 10 : chapterIndex < 0 ? 26 : 10);
      const orbitY = reducedMotion ? 0 : (
        (glide.vertical - 0.75) * 1.5
        + Math.sin(time * 0.00118 + chapterProgress * 1.1) * 0.18
      ) * (compact ? 11 : chapterIndex < 0 ? 18 : 8);
      let laneMinX = displaySize * 0.58;
      let laneMaxX = width - displaySize * 0.58;
      let laneMinY = Math.max(84, displaySize * 0.58);
      let laneMaxY = height - displaySize * 0.58;
      if (chapterIndex < 0) {
        // The previous hard-coded right lane erased every authored lateral
        // curve. These four connected corridors frame, rather than cross,
        // the two whole words and the closing thought.
        if (compact) {
          if (flight < 0.46) {
            laneMinX = width * 0.68;
            laneMinY = height * 0.17;
            laneMaxY = height * 0.29;
          } else {
            laneMinX = width * 0.79;
            laneMinY = height * 0.26;
            laneMaxY = height * 1.16;
          }
        } else if (flight < 0.43) {
          laneMinX = width * 0.08;
          laneMaxX = width * 0.96;
          laneMinY = height * 0.15;
          laneMaxY = height * 0.32;
        } else if (flight < 0.7) {
          laneMinX = width * 0.09;
          laneMaxX = width * 0.28;
          laneMinY = height * 0.32;
          laneMaxY = height * 0.7;
        } else if (flight < 0.82) {
          laneMinX = width * 0.1;
          laneMaxX = width * 0.92;
          laneMinY = height * 0.73;
          laneMaxY = height * 0.92;
        } else {
          laneMinX = width * 0.69;
          laneMaxX = width * 0.98;
          laneMinY = height * 0.79;
          laneMaxY = height * 1.25;
        }
      }
      const naturalX = point.x + orbitX;
      const naturalY = point.y + orbitY;
      // In the held Namaste shot the cursor only bends the authored route.
      // In the product theatre the same actor becomes a small offset pointer
      // companion while the real cursor remains untouched.
      const pointerDrive = finePointer.matches && !compact && !reducedMotion
        ? pointerPresence * (chapterIndex < 0 ? 0.72 : 0.96)
        : 0;
      const corridorCoast = chapterIndex < 0 && !compact
        ? Math.min(
          smooth(Math.abs(flight - 0.43) / 0.045),
          smooth(Math.abs(flight - 0.7) / 0.045),
          smooth(Math.abs(flight - 0.82) / 0.045),
        )
        : 1;
      const steering = pointerDrive * corridorCoast;
      const pointerSideOffset = pointerCanvasX > width * 0.76 ? -44 : 44;
      const pointerLift = chapterIndex < 0 ? 0 : -34;
      const cursorGoalX = pointerCanvasX + (chapterIndex < 0 ? 0 : pointerSideOffset);
      const cursorGoalY = pointerCanvasY + pointerLift;
      const cursorOffsetX = clamp(
        (cursorGoalX - naturalX) * (chapterIndex < 0 ? 0.43 : 0.94),
        -width * (chapterIndex < 0 ? 0.17 : 0.68),
        width * (chapterIndex < 0 ? 0.17 : 0.68),
      );
      const cursorOffsetY = clamp(
        (cursorGoalY - naturalY) * (chapterIndex < 0 ? 0.34 : 0.92),
        -height * (chapterIndex < 0 ? 0.12 : 0.68),
        height * (chapterIndex < 0 ? 0.12 : 0.68),
      );
      const targetX = clamp(naturalX + cursorOffsetX * steering, laneMinX, laneMaxX);
      const targetY = clamp(naturalY + cursorOffsetY * steering, laneMinY, laneMaxY);

      if (!positionReady || reducedMotion) {
        displayX = targetX;
        displayY = targetY;
        velocityX = 0;
        velocityY = 0;
        positionReady = true;
      } else {
        // The route is only a target. A damped body follows it with inertia, so
        // wheel notches become one continuous flight rather than direct scrubbing.
        const frequency = compact ? 4.1 : chapterIndex < 0 ? 4.05 : 3.6;
        const damping = frequency * 2;
        velocityX += ((targetX - displayX) * frequency ** 2 - velocityX * damping) * deltaSeconds;
        velocityY += ((targetY - displayY) * frequency ** 2 - velocityY * damping) * deltaSeconds;
        const speed = Math.hypot(velocityX, velocityY);
        const speedLimit = Math.max(width, height) * (compact ? 0.94 : 1.08);
        if (speed > speedLimit) {
          const limit = speedLimit / speed;
          velocityX *= limit;
          velocityY *= limit;
        }
        displayX += velocityX * deltaSeconds;
        displayY += velocityY * deltaSeconds;
      }

      const butterflyPointerDistance = Math.hypot(
        pointerCanvasX - displayX,
        pointerCanvasY - displayY,
      );
      const butterflyHover = pointerDrive * smooth(
        1 - butterflyPointerDistance / Math.max(170, displaySize * 1.18),
      );
      const pointerAwayX = displayX - pointerCanvasX;
      const pointerAwayY = displayY - pointerCanvasY;
      const proximityDrift = chapterIndex < 0 ? 9 : 1.8;
      const interactiveX = pointerAwayX / Math.max(1, butterflyPointerDistance) * butterflyHover * proximityDrift;
      const interactiveY = pointerAwayY / Math.max(1, butterflyPointerDistance) * butterflyHover * proximityDrift * 0.7;
      const flightDelta = chapterProgress - lastFlight;
      lastFlight = chapterProgress;
      const targetScrollEnergy = Math.min(
        1,
        (Math.abs(flightDelta) / Math.max(wingDelta, 1)) * 640,
      );
      scrollEnergy += (targetScrollEnergy - scrollEnergy) * (1 - Math.exp(-wingDelta * 0.008));

      // The route is a fallback heading at low speed. Once the body really
      // moves, its head follows the measured flight velocity; this lets a
      // cursor-led turn and the autonomous loop read as actual flight.
      const tangentLength = Math.max(0.001, Math.hypot(point.tx, point.ty));
      const tangentX = point.tx / tangentLength;
      const tangentY = point.ty / tangentLength;
      const routeHeading = Math.atan2(tangentY, tangentX);
      const lateralVelocity = velocityX * -tangentY + velocityY * tangentX;
      const physicalSpeed = Math.hypot(velocityX, velocityY);
      const motionHeading = physicalSpeed > 22 ? Math.atan2(velocityY, velocityX) : routeHeading;
      const motionWeight = smooth((physicalSpeed - 16) / 124) * (pointerDrive > 0.2 ? 0.91 : 0.69);
      const targetHeading = routeHeading + angleDelta(routeHeading, motionHeading) * motionWeight;
      const ahead = flightPoint(Math.min(1, flight + 0.012), flightRoute);
      const aheadHeading = chapterIndex < 0 ? Math.atan2(ahead.ty, ahead.tx) : routeHeading;
      const pathTurn = angleDelta(routeHeading, aheadHeading);
      if (!headingReady || reducedMotion) {
        flightHeading = targetHeading;
        headingReady = true;
      } else {
        const correction = angleDelta(flightHeading, targetHeading);
        const turnResponse = 3.1 + Math.min(3.6, physicalSpeed / 95);
        flightHeading += correction * (1 - Math.exp(-turnResponse * deltaSeconds));
        const bankTarget = clamp(
          pathTurn * 0.44
          + correction * 0.24
          + lateralVelocity / Math.max(520, physicalSpeed * 5.5),
          -0.27,
          0.27,
        );
        flightBank += (bankTarget - flightBank) * (1 - Math.exp(-4.1 * deltaSeconds));
      }

      const pointerEnergy = Math.min(1, steering * 0.22 + butterflyHover * 0.48 + pointerMotion * 0.54);
      const previousStroke = wingStroke(wingPhase);
      wingPhase = reducedMotion
        ? 0.66
        : (wingPhase + wingDelta * (
          (0.00175
          + Math.sin(time * 0.00073) * 0.00028
          + Math.sin(time * 0.00131 + 1.4) * 0.00013
          + pointerEnergy * 0.00046
          + scrollEnergy * 0.00032) * (1 - previousStroke.glide * 0.61)
        )) % 1;
      const wingCycle = wingPhase;
      const nearStroke = wingStroke(wingCycle);
      const farStroke = wingStroke(wingCycle - 0.008);
      // Wing mechanics belong to the membrane. Translating the whole animal
      // on every clap was the visible judder; the body now rides one damped
      // flight curve and receives only a sub-pixel breathing offset.
      const lateralDrift = reducedMotion
        ? 0
        : (
          Math.sin(time * 0.00081 + flight * 6.1) * 0.58
          + Math.sin(time * 0.00137 + 1.9) * 0.27
          + Math.sin(time * 0.00049 + 4.2) * 0.15
        ) * (compact ? 1.1 : 1.65) * (0.72 + nearStroke.glide * 0.28);
      const verticalDrift = reducedMotion ? 0 : (
        Math.sin(time * 0.00149 + flight * 4.2) * 0.65
        + Math.sin(time * 0.00241 + 2.5) * 0.35
      ) * (compact ? 0.8 : 1.25);
      const wingBreath = reducedMotion
        ? 0
        : (nearStroke.support - nearStroke.drop) * (chapterIndex < 0 ? 0.72 : 0.36);
      const flightImpulseX = -Math.sin(flightHeading) * lateralDrift;
      const flightImpulseY = Math.cos(flightHeading) * lateralDrift + verticalDrift - wingBreath;
      // The fixed actor belongs to the story, never the site navigation.
      const silhouetteTop = displayY - displaySize * (compact ? 0.46 : 0.48);
      const headerClearance = chapterIndex < 0
        ? smooth((silhouetteTop - (compact ? 100 : 84)) / (compact ? 70 : 78))
        : smooth((silhouetteTop - (compact ? 78 : 64)) / (compact ? 36 : 36));
      const pointerPresenceGain = chapterIndex < 0 ? 1 : 0.16 + pointerPresence * 0.84;
      const alpha = actorAlpha * headerClearance * pointerPresenceGain;
      const pointerSide = (pointerAwayX * -tangentY + pointerAwayY * tangentX)
        / Math.max(1, butterflyPointerDistance);
      const pointerBank = butterflyHover * pointerSide * 0.16;
      if (chapterIndex < 0 && !reducedMotion) {
        // A faint reflected warmth on the real letterforms connects the
        // courier's close pass to the language change without another object.
        const distanceFromWord = Math.hypot(
          (displayX - width * 0.5) / (width * 0.44),
          (displayY - height * 0.45) / (height * 0.54),
        );
        const wordLight = smooth((1.3 - distanceFromWord) / 0.9) * actorAlpha;
        if (Math.abs(wordLight - lastWordLight) > 0.018) {
          activeBridge.style.setProperty('--actor-word-light', wordLight.toFixed(2));
          lastWordLight = wordLight;
        }
      }
      // A heading reversal is a yawing turn, not an upside-down 2D spin.
      // Near vertical travel the wings become edge-on, then reopen facing the
      // new horizontal direction while the head stays the leading edge.
      const headingCosine = Math.cos(flightHeading);
      const facingScaleX = reducedMotion ? 1 : Math.sign(headingCosine || 1) * Math.max(0.4, Math.abs(headingCosine));
      const flightPitch = Math.atan2(Math.sin(flightHeading), Math.abs(headingCosine) + 0.001);
      const directionalRotation = headingCosine >= 0
        ? flightPitch - SOURCE_FORWARD_ANGLE
        : -flightPitch + SOURCE_FORWARD_ANGLE;
      const liveRotation = directionalRotation + flightBank + pointerBank + (reducedMotion
        ? 0
        : Math.sin(time * 0.00115) * 0.032 + Math.sin(time * 0.0022 + 1) * 0.016 + (nearStroke.closure - 0.34) * 0.025);

      context.save();
      context.translate(displayX + interactiveX + flightImpulseX, displayY + interactiveY + flightImpulseY);
      context.rotate(liveRotation);
      context.scale(displayScale * facingScaleX, displayScale);
      context.globalCompositeOperation = 'screen';
      context.globalAlpha = alpha * materialize * (0.05 + nearStroke.thrust * 0.026);
      context.drawImage(prepared.glow, -SOURCE_SIZE / 2, -SOURCE_SIZE / 2);
      context.globalCompositeOperation = 'source-over';
      context.globalAlpha = alpha * materialize * 0.012;
      context.drawImage(prepared.cutout, -SOURCE_SIZE / 2, -SOURCE_SIZE / 2);

      drawFlexibleWing(
        context,
        prepared.farWing,
        prepared.farMesh,
        FAR_WING_HINGE,
        2,
        farStroke,
        alpha * materialize * 0.86,
      );
      drawFlexibleWing(
        context,
        prepared.nearWing,
        prepared.nearMesh,
        NEAR_WING_HINGE,
        1,
        nearStroke,
        alpha * materialize * 0.96,
      );
      context.globalAlpha = alpha * materialize * 0.96;
      context.drawImage(prepared.body, -SOURCE_SIZE / 2, -SOURCE_SIZE / 2);
      context.restore();

      context.save();
      context.globalCompositeOperation = 'screen';
      const cos = Math.cos(liveRotation);
      const sin = Math.sin(liveRotation);
      const scanPosition = reducedMotion
        ? SOURCE_SIZE * 0.12
        : ((time * 0.0002) % 1) * SOURCE_SIZE - SOURCE_SIZE / 2;
      // The photographic membrane stays clean through the settled flight.
      // Tracked marks belong only to its entrance, not a perpetual glitter veil.
      const trackedOpacity = 1 - smooth((raw - 0.12) / 0.12);
      for (let index = 0; trackedOpacity > 0.015 && index < prepared.nodes.length; index += 1) {
        const node = prepared.nodes[index];
        const sourcePoint: Point = [node.x + SOURCE_CENTER, node.y + SOURCE_CENTER];
        const projectedPoint = node.wing === 1
          ? projectFlexibleWingPoint(sourcePoint, NEAR_WING_HINGE, 1, nearStroke)
          : node.wing === 2
            ? projectFlexibleWingPoint(sourcePoint, FAR_WING_HINGE, 2, farStroke)
            : sourcePoint;
        const localX = (projectedPoint[0] - SOURCE_CENTER) * displayScale;
        const localY = (projectedPoint[1] - SOURCE_CENTER) * displayScale;
        const wingDepth = (projectedPoint[0] - SOURCE_CENTER) / SOURCE_CENTER;
        const yawedX = localX * facingScaleX;
        const x = displayX + flightImpulseX + interactiveX * (1 + wingDepth * 0.08) + yawedX * cos - localY * sin;
        const y = displayY + flightImpulseY + interactiveY * (1 - wingDepth * 0.06) + yawedX * sin + localY * cos;

        const pointerDx = x - pointerCanvasX;
        const pointerDy = y - pointerCanvasY;
        const pointerDistance = Math.hypot(pointerDx, pointerDy);
        const pointerInfluence = pointerPresence * smooth(1 - pointerDistance / Math.max(96, displaySize * 0.68));
        const revealEdge = (node.x / SOURCE_SIZE + 0.5) * 0.28;
        const trackedReveal = smooth(clamp01((materialize - revealEdge) / 0.72));
        const shimmer = 0.5 + 0.5 * Math.sin(time * 0.0027 + node.phase * Math.PI * 2);
        const scanGlow = Math.max(0, 1 - Math.abs(node.x - scanPosition) / 34);
        const nodeOpacity = alpha * trackedReveal * trackedOpacity * (
          0.2
          + node.luminance * 0.24
          + shimmer * 0.13
          + scanGlow * 0.42
          + pointerInfluence * 0.28
        );
        drawTrackedMark(context, node, x, y, nodeOpacity, Math.max(0.76, displayScale * 1.94));
      }
      context.restore();

      if (inView && !reducedMotion) scheduleDraw();
    }

    source.onload = () => {
      if (!active) return;
      prepared = prepareButterfly(source);
      scheduleDraw();
    };
    source.src = '/bridge-butterfly-source-v3.png';

    window.addEventListener('resize', resize);
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      bridgeVisible = Boolean(entry?.isIntersecting);
      inView = bridgeVisible || productVisible;
      if (inView) { lateralGlide?.play(); verticalGlide?.play(); }
      else { lateralGlide?.pause(); verticalGlide?.pause(); }
      if (inView) scheduleDraw();
    }, { rootMargin: '120px 0px' });
    visibilityObserver.observe(activeBridge);
    const productObserver = new IntersectionObserver(([entry]) => {
      productVisible = Boolean(entry?.isIntersecting);
      inView = bridgeVisible || productVisible;
      if (inView) { lateralGlide?.play(); verticalGlide?.play(); }
      else { lateralGlide?.pause(); verticalGlide?.pause(); }
      if (inView) scheduleDraw();
    });
    if (productTarget) productObserver.observe(productTarget);
    const onPointerMove = (event: globalThis.PointerEvent) => {
      if (event.pointerType === 'touch') return;
      if (previousPointerTime) {
        const interval = Math.max(8, event.timeStamp - previousPointerTime);
        const travel = Math.hypot(event.clientX - previousPointerX, event.clientY - previousPointerY);
        pointerMotion = Math.max(pointerMotion, Math.min(1, travel / interval / 1.45));
      }
      previousPointerX = event.clientX;
      previousPointerY = event.clientY;
      previousPointerTime = event.timeStamp;
      pointerX.set((event.clientX / Math.max(1, width) - 0.5) * 2);
      pointerY.set((event.clientY / Math.max(1, height) - 0.5) * 2);
      pointerActive.set(1);
      window.clearTimeout(pointerIdleTimer);
      pointerIdleTimer = window.setTimeout(() => {
        pointerActive.set(0);
        previousPointerTime = 0;
      }, 1900);
    };
    const onPointerOut = (event: globalThis.PointerEvent) => {
      if (!event.relatedTarget) {
        pointerActive.set(0);
        previousPointerTime = 0;
        window.clearTimeout(pointerIdleTimer);
      }
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerout', onPointerOut);
    const unsubscribeProgress = progress.on('change', scheduleDraw);
    const unsubscribeX = pointerX.on('change', scheduleDraw);
    const unsubscribeY = pointerY.on('change', scheduleDraw);
    const unsubscribePresence = pointerActive.on('change', scheduleDraw);
    resize();

    return () => {
      active = false;
      window.clearTimeout(pointerIdleTimer);
      lateralGlide?.revert();
      verticalGlide?.revert();
      activeBridge.style.removeProperty('--actor-word-light');
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerout', onPointerOut);
      visibilityObserver.disconnect();
      productObserver.disconnect();
      unsubscribeProgress();
      unsubscribeX();
      unsubscribeY();
      unsubscribePresence();
      source.onload = null;
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [pointerActive, pointerX, pointerY, portalTarget, progress, reducedMotion]);

  return portalTarget
    ? createPortal(<canvas ref={canvasRef} className={styles.relayCanvas} aria-hidden="true" />, portalTarget)
    : null;
}

function LanguageWord({
  progress,
  pointerX,
  pointerY,
}: ProgressProps & { pointerX: MotionValue<number>; pointerY: MotionValue<number> }) {
  const planeRotateX = useTransform(pointerY, [-1, 1], [1.15, -1.15], { clamp: true });
  const planeRotateY = useTransform(pointerX, [-1, 1], [-2.1, 2.1], { clamp: true });
  const romanOpacity = useTransform(progress, [0, 0.1, 0.48, 0.6], [0.58, 1, 1, 0], { clamp: true });
  const romanY = useTransform(progress, [0, 0.16, 0.48, 0.6], [22, 0, 0, -54], { clamp: true });
  const romanScale = useTransform(progress, [0, 0.16, 0.48, 0.6], [0.94, 1, 1, 1.045], { clamp: true });
  const romanRotateX = useTransform(progress, [0, 0.16, 0.48, 0.6], [7, 0, 0, -14], { clamp: true });
  const romanZ = useTransform(progress, [0, 0.16, 0.48, 0.6], [-68, 0, 0, -154], { clamp: true });
  const romanLetterSpacing = useTransform(
    progress,
    [0, 0.16, 0.48, 0.6],
    ['-0.075em', '-0.047em', '-0.047em', '-0.018em'],
    { clamp: true },
  );
  const hindiOpacity = useTransform(progress, [0, 0.52, 0.62, 0.72, 0.8, 1], [0, 0, 1, 1, 0, 0], { clamp: true });
  const hindiY = useTransform(progress, [0.52, 0.62, 0.72, 0.8], [34, 0, 0, -22], { clamp: true });
  const hindiScale = useTransform(progress, [0.52, 0.62, 0.72, 0.8], [0.89, 1, 1, 1.018], { clamp: true });
  const hindiRotateX = useTransform(progress, [0.52, 0.62, 0.72, 0.8], [14, 0, 0, -5], { clamp: true });
  const hindiZ = useTransform(progress, [0.52, 0.62, 0.72, 0.8], [-126, 0, 0, -54], { clamp: true });
  const hindiLetterSpacing = useTransform(
    progress,
    [0.52, 0.62, 0.72, 0.8],
    ['0.035em', '-0.018em', '-0.018em', '-0.005em'],
    { clamp: true },
  );
  const auraOpacity = useTransform(
    progress,
    [0, 0.2, 0.48, 0.61, 0.79, 0.9],
    [0.04, 0.12, 0.18, 0.3, 0.14, 0],
    { clamp: true },
  );
  const auraScale = useTransform(progress, [0, 0.48, 0.64, 0.9], [0.76, 1, 1.16, 1.3], { clamp: true });
  const auraX = useTransform(progress, [0.08, 0.61, 0.88], [54, 0, -64], { clamp: true });

  return (
    <div className={styles.wordStage} aria-hidden="true">
      <motion.span className={styles.wordAura} style={{ opacity: auraOpacity, scale: auraScale, x: auraX }} />
      <motion.div className={styles.languagePlane} style={{ rotateX: planeRotateX, rotateY: planeRotateY }}>
        <motion.span
          className={`${styles.languageLabel} ${styles.romanWord}`}
          style={{
            opacity: romanOpacity,
            y: romanY,
            z: romanZ,
            scale: romanScale,
            rotateX: romanRotateX,
            letterSpacing: romanLetterSpacing,
          }}
        >
          namaste
        </motion.span>
        <motion.span
          lang="hi"
          className={`${styles.languageLabel} ${styles.hindiWord}`}
          style={{
            opacity: hindiOpacity,
            y: hindiY,
            z: hindiZ,
            scale: hindiScale,
            rotateX: hindiRotateX,
            letterSpacing: hindiLetterSpacing,
          }}
        >
          नमस्ते
        </motion.span>
      </motion.div>
    </div>
  );
}

function FinalCopy({ progress }: ProgressProps) {
  const opacity = useTransform(progress, [0, 0.67, 0.78, 1], [0, 0, 1, 1], { clamp: true });
  const y = useTransform(progress, [0.67, 0.78, 1], [26, 0, 0], { clamp: true });
  const scale = useTransform(progress, [0.67, 0.78, 1], [0.968, 1, 1], { clamp: true });
  const leadOpacity = useTransform(progress, [0, 0.66, 0.75, 1], [0, 0, 1, 1], { clamp: true });
  const leadX = useTransform(progress, [0.66, 0.75, 0.95, 1], [-34, 0, -2, 0], { clamp: true });
  const leadY = useTransform(progress, [0.66, 0.75, 1], [15, 0, 0], { clamp: true });
  const leadZ = useTransform(progress, [0.66, 0.75, 1], [-94, 0, 0], { clamp: true });
  const leadRotateY = useTransform(progress, [0.66, 0.75, 1], [-6, 0, 0], { clamp: true });
  const lockOpacity = useTransform(progress, [0, 0.7, 0.79, 1], [0, 0, 1, 1], { clamp: true });
  const lockX = useTransform(progress, [0.7, 0.79, 0.96, 1], [38, 0, 2, 0], { clamp: true });
  const lockY = useTransform(progress, [0.7, 0.79, 1], [19, 0, 0], { clamp: true });
  const lockZ = useTransform(progress, [0.7, 0.79, 1], [-104, 0, 0], { clamp: true });
  const lockRotateY = useTransform(progress, [0.7, 0.79, 1], [7, 0, 0], { clamp: true });
  const detailOpacity = useTransform(progress, [0, 0.76, 0.84, 1], [0, 0, 1, 1], { clamp: true });
  const detailY = useTransform(progress, [0.76, 0.84, 1], [10, 0, 0], { clamp: true });

  return (
    <motion.div className={styles.finalCopy} style={{ opacity, y, scale }}>
      <motion.h2 id="story-bridge-title" className={styles.storyTitle}>
        <motion.span
          className={styles.titleLead}
          style={{ opacity: leadOpacity, x: leadX, y: leadY, z: leadZ, rotateY: leadRotateY }}
        >
          Your thought stays
        </motion.span>
        <motion.em
          className={styles.titleLock}
          style={{ opacity: lockOpacity, x: lockX, y: lockY, z: lockZ, rotateY: lockRotateY }}
        >
          intact.
        </motion.em>
      </motion.h2>
      <motion.p className={styles.storyDetail} style={{ opacity: detailOpacity, y: detailY }}>
        Roman keys become clean Hindi Unicode inside the real BhashaYantra workstation.
      </motion.p>
    </motion.div>
  );
}

export function StoryBridge() {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const reducedMotion = Boolean(useReducedMotion());
  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ['start start', 'end end'] });
  const progress = useSpring(scrollYProgress, { stiffness: 72, damping: 25, mass: 0.68 });
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const pointerActive = useMotionValue(0);
  const relayX = useSpring(pointerX, { stiffness: 88, damping: 25, mass: 0.38 });
  const relayY = useSpring(pointerY, { stiffness: 88, damping: 25, mass: 0.38 });
  const relayActive = useSpring(pointerActive, { stiffness: 110, damping: 22, mass: 0.34 });
  const haloX = useTransform(relayX, [-1, 1], [-56, 56], { clamp: true });
  const haloY = useTransform(relayY, [-1, 1], [-28, 28], { clamp: true });
  const haloOpacity = useTransform(relayActive, [0, 1], [0.035, 0.2], { clamp: true });

  const upperGlowOpacity = useTransform(progress, [0, 0.12, 0.44, 0.74, 1], [0.02, 0.15, 0.2, 0.07, 0], { clamp: true });
  const lowerGlowOpacity = useTransform(progress, [0, 0.58, 0.86, 1], [0, 0.02, 0.18, 0.1], { clamp: true });
  const lowerGlowScale = useTransform(progress, [0.54, 1], [0.72, 1.12], { clamp: true });

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    pointerX.set(((event.clientX - bounds.left) / bounds.width - 0.5) * 2);
    pointerY.set(((event.clientY - bounds.top) / bounds.height - 0.5) * 2);
    pointerActive.set(1);
  };

  const resetPointer = () => {
    pointerX.set(0);
    pointerY.set(0);
    pointerActive.set(0);
  };

  return (
    <section
      id="story-bridge"
      ref={sectionRef}
      aria-labelledby="story-bridge-title"
      data-sc-act="flow"
      data-sc-drift="#060604"
      className={styles.section}
    >
      <div
        ref={stageRef}
        className={styles.stage}
        onPointerMove={handlePointerMove}
        onPointerEnter={(event) => {
          if (event.pointerType !== 'touch' && !reducedMotion) pointerActive.set(1);
        }}
        onPointerLeave={resetPointer}
      >
        <div className={styles.grain} aria-hidden="true" />
        <motion.div className={styles.upperGlow} style={{ opacity: upperGlowOpacity }} aria-hidden="true" />
        <motion.div className={styles.lowerGlow} style={{ opacity: lowerGlowOpacity, scale: lowerGlowScale }} aria-hidden="true" />
        <motion.div
          className={styles.pointerHalo}
          style={{ x: haloX, y: haloY, opacity: haloOpacity }}
          aria-hidden="true"
        />
        <ButterflyRelay
          progress={progress}
          pointerX={pointerX}
          pointerY={pointerY}
          pointerActive={pointerActive}
          reducedMotion={reducedMotion}
        />
        <LanguageWord progress={progress} pointerX={relayX} pointerY={relayY} />
        <FinalCopy progress={progress} />
      </div>
    </section>
  );
}
