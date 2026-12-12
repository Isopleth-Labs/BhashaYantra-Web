'use client';

import { useReducedMotion, useScroll } from 'motion/react';
import { useEffect, useRef } from 'react';
import styles from './story-current.module.css';

type FishNode = { x: number; y: number; light: number; phase: number; kind: 0 | 1 | 2 };
type FishAsset = { image: HTMLCanvasElement; nodes: FishNode[] };

const SIZE = 512;
const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const smooth = (value: number) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};

function prepareFish(source: HTMLImageElement): FishAsset | null {
  const image = document.createElement('canvas');
  image.width = SIZE;
  image.height = SIZE;
  const context = image.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(source, 0, 0, SIZE, SIZE);
  const data = context.getImageData(0, 0, SIZE, SIZE).data;
  const nodes: FishNode[] = [];

  for (let y = 14; y < SIZE - 14; y += 13) {
    for (let x = 14; x < SIZE - 14; x += 13) {
      const at = (y * SIZE + x) * 4;
      if (data[at + 3] < 150) continue;
      const light = (data[at] * 0.31 + data[at + 1] * 0.57 + data[at + 2] * 0.12) / 255;
      if (light < 0.21) continue;
      const key = (x * 71 + y * 43) % 101;
      if (key > 47) continue;
      nodes.push({ x, y, light, phase: key / 101, kind: key % 13 === 0 ? 2 : key % 5 === 0 ? 1 : 0 });
    }
  }

  return { image, nodes };
}

function drawWake(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  time: number,
  intensity: number,
) {
  if (intensity <= 0) return;
  context.save();
  context.globalCompositeOperation = 'screen';
  context.filter = 'blur(17px)';
  for (let index = 0; index < 3; index += 1) {
    const phase = time * (0.00028 + index * 0.00005) + index * 2.13;
    const drift = Math.sin(phase) * (24 + index * 9) * scale;
    const centerX = x - (62 + index * 39) * scale + drift;
    const centerY = y + (12 + index * 19) * scale;
    const radius = (118 + index * 31) * scale;
    const glow = context.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius);
    glow.addColorStop(0, `rgba(230, 186, 112, ${0.17 * intensity})`);
    glow.addColorStop(0.34, `rgba(178, 122, 54, ${0.075 * intensity})`);
    glow.addColorStop(1, 'rgba(130, 88, 38, 0)');
    context.fillStyle = glow;
    context.beginPath();
    context.ellipse(centerX, centerY, radius, radius * (0.28 + index * 0.04), -0.26, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

function drawWaterField(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
  progress: number,
  intensity: number,
) {
  if (intensity <= 0) return;
  context.save();
  context.globalCompositeOperation = 'screen';
  context.filter = 'blur(9px)';
  const waterline = height * (0.46 + progress * 0.33);

  // Broad refracted light volumes, not outlined ripples or a drawn path.
  for (let index = 0; index < 8; index += 1) {
    const seed = index * 2.399;
    const centerX = width * (0.59 + index * 0.057)
      + Math.sin(time * (0.00032 + index * 0.000027) + seed) * 18;
    const centerY = waterline + Math.sin(time * 0.00066 + seed) * 22 + (index % 3 - 1) * 18;
    const radius = 60 + (index % 3) * 22;
    const gradient = context.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius);
    gradient.addColorStop(0, `rgba(235, 191, 118, ${0.12 * intensity})`);
    gradient.addColorStop(0.37, `rgba(174, 119, 53, ${0.055 * intensity})`);
    gradient.addColorStop(1, 'rgba(134, 82, 35, 0)');
    context.fillStyle = gradient;
    context.beginPath();
    context.ellipse(centerX, centerY, radius * 1.75, radius * 0.22, -0.28, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

function drawFish(
  context: CanvasRenderingContext2D,
  asset: FishAsset,
  x: number,
  y: number,
  size: number,
  time: number,
  opacity: number,
  reveal: number,
  scrollDrive: number,
  bank: number,
) {
  const scale = size / SIZE;
  const tailSwing = Math.sin(time * (0.0028 + scrollDrive * 0.00045)) * (7.5 + scrollDrive * 2.5);
  const bodySway = Math.sin(time * 0.00113 + 1.4) * 0.018;
  const angle = 0.57 + bank + bodySway;

  context.save();
  context.translate(x, y);
  context.rotate(angle);
  context.scale(scale, scale);
  context.globalAlpha = opacity;
  context.imageSmoothingEnabled = true;

  // The head stays stable while many overlapping source strips bend the tail.
  // This preserves the photographic scales and avoids a rigid sprite wobble.
  for (let sourceX = 0; sourceX < SIZE; sourceX += 8) {
    const tailWeight = (1 - smooth((sourceX - 38) / 300)) ** 1.7;
    const wave = tailSwing * tailWeight * Math.sin(sourceX * 0.009 + time * 0.0021);
    context.drawImage(asset.image, sourceX, 0, 9, SIZE, sourceX - SIZE / 2, -SIZE / 2 + wave, 9, SIZE);
  }

  // A silhouette-locked Weave-like code scan. Marks never float outside the
  // fish, so the photograph reads first and the glitch remains a material cue.
  const scan = ((time * 0.00028) % 1) * SIZE;
  for (const node of asset.nodes) {
    const tailWeight = (1 - smooth((node.x - 38) / 300)) ** 1.7;
    const wave = tailSwing * tailWeight * Math.sin(node.x * 0.009 + time * 0.0021);
    const scanLight = Math.max(0, 1 - Math.abs(node.x - scan) / 48);
    const phaseLight = 0.5 + Math.sin(time * 0.0022 + node.phase * Math.PI * 2) * 0.5;
    context.globalAlpha = opacity * reveal * (0.15 + scanLight * 0.39 + phaseLight * 0.08) * node.light;
    context.fillStyle = '#f0c584';
    context.strokeStyle = '#f0c584';
    const markX = node.x - SIZE / 2;
    const markY = node.y - SIZE / 2 + wave;
    if (node.kind === 0) context.fillRect(markX, markY, 2.5, 2.5);
    else if (node.kind === 1) {
      context.lineWidth = 1.3;
      context.beginPath();
      context.moveTo(markX - 3, markY);
      context.lineTo(markX + 3, markY);
      context.moveTo(markX, markY - 3);
      context.lineTo(markX, markY + 3);
      context.stroke();
    } else context.strokeRect(markX - 2.4, markY - 2.4, 4.8, 4.8);
  }
  context.restore();
}

/** One viewport-space current bridges the last word to the first workstation. */
export function StoryCurrent() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const { scrollY } = useScroll();
  const reducedMotion = Boolean(useReducedMotion());

  useEffect(() => {
    if (reducedMotion) return;
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    const bridge = document.getElementById('story-bridge');
    const firstChapter = document.getElementById('start-typing');
    if (!canvas || !overlay || !bridge || !firstChapter) return;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    if (!context) return;

    let width = 1;
    let height = 1;
    let start = 0;
    let end = 1;
    let frame = 0;
    let lastTime = 0;
    let active = true;
    let asset: FishAsset | null = null;
    let positionReady = false;
    let displayX = 0;
    let displayY = 0;
    let velocityX = 0;
    let velocityY = 0;
    let pointerX = -1000;
    let pointerY = -1000;
    let pointerActive = false;
    let lastScroll = scrollY.get();
    let scrollDrive = 0;
    const source = new Image();

    const schedule = () => {
      if (!active || frame) return;
      frame = window.requestAnimationFrame(render);
    };

    const measure = () => {
      width = Math.max(1, Math.round(overlay.clientWidth));
      height = Math.max(1, Math.round(window.innerHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, width < 760 ? 1.5 : 1.75);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      const bridgeTop = bridge.getBoundingClientRect().top + window.scrollY;
      const bridgeTravel = Math.max(height, bridge.offsetHeight - height);
      const bridgeEnd = bridgeTop + bridgeTravel;
      const chapterTop = firstChapter.getBoundingClientRect().top + window.scrollY;
      start = bridgeTop + bridgeTravel * 0.77;
      end = Math.max(bridgeEnd, chapterTop) + height * 0.82;
      positionReady = false;
      schedule();
    };

    const pointerMove = (event: globalThis.PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointerX = event.clientX;
      pointerY = event.clientY;
      pointerActive = true;
    };
    const pointerLeave = () => { pointerActive = false; };

    function render(time: number) {
      frame = 0;
      context.clearRect(0, 0, width, height);
      const pageY = scrollY.get();
      const progress = clamp((pageY - start) / Math.max(1, end - start));
      if (!asset || pageY < start - 100 || pageY > end + 100) return;

      const delta = Math.min(0.04, Math.max(0.008, (time - (lastTime || time - 16)) / 1000));
      lastTime = time;
      const travel = pageY - lastScroll;
      lastScroll = pageY;
      const targetDrive = clamp(Math.abs(travel) / Math.max(1, height * 0.021));
      scrollDrive += (targetDrive - scrollDrive) * (1 - Math.exp(-delta * 3.2));
      const compact = width < 760;
      const size = Math.min(width * (compact ? 0.36 : 0.19), compact ? 174 : 252);
      const authoredX = width * (compact
        ? 0.91 - Math.sin(progress * Math.PI) * 0.02
        : 0.86 + Math.sin(progress * Math.PI * 0.87) * 0.047);
      // A longer downward swim remains visible through the actual gap between
      // the departing bridge copy and the first workstation chapter.
      const authoredY = height * (0.35 + progress * 0.62);
      const wander = (
        Math.sin(time * 0.00071 + 0.6) * 0.58
        + Math.sin(time * 0.00121 + 2.3) * 0.28
        + Math.sin(time * 0.00042 + 4.8) * 0.14
      ) * (compact ? 7 : 16);
      const pointerDistance = Math.hypot(pointerX - authoredX, pointerY - authoredY);
      const pointerPressure = pointerActive ? smooth(1 - pointerDistance / (compact ? 125 : 230)) : 0;
      const steer = clamp((authoredX - pointerX) / Math.max(1, pointerDistance), -1, 1)
        * pointerPressure * (compact ? 15 : 31);
      const targetX = authoredX + wander + steer;
      const targetY = authoredY;

      if (!positionReady) {
        displayX = targetX;
        displayY = targetY;
        positionReady = true;
      } else {
        const frequency = compact ? 5.4 : 4.8;
        const damping = frequency * 2;
        velocityX += ((targetX - displayX) * frequency ** 2 - velocityX * damping) * delta;
        velocityY += ((targetY - displayY) * frequency ** 2 - velocityY * damping) * delta;
        displayX += velocityX * delta;
        displayY += velocityY * delta;
      }

      const reveal = smooth(progress / 0.17);
      const fade = 1 - smooth((progress - (compact ? 0.51 : 0.76)) / (compact ? 0.19 : 0.21));
      const opacity = reveal * fade;
      const fishScale = 0.96 + progress * 0.09;
      drawWaterField(context, width, height, time, progress, opacity * (0.82 + scrollDrive * 0.18));
      drawWake(context, displayX, displayY, size / 250, time, opacity * (0.65 + scrollDrive * 0.35));
      drawFish(
        context,
        asset,
        displayX,
        displayY,
        size * fishScale,
        time,
        opacity,
        reveal,
        scrollDrive,
        clamp(velocityX / 500, -0.085, 0.085),
      );
      if (active && pageY >= start - 100 && pageY <= end + 100) schedule();
    }

    source.onload = () => {
      if (!active) return;
      asset = prepareFish(source);
      schedule();
    };
    const assetObserver = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      source.src = '/bridge-fish-source-v1.png';
      assetObserver.disconnect();
    }, { rootMargin: '900px 0px' });
    assetObserver.observe(bridge);
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(bridge);
    resizeObserver.observe(overlay);
    window.addEventListener('resize', measure);
    window.addEventListener('pointermove', pointerMove, { passive: true });
    window.addEventListener('pointerleave', pointerLeave);
    const unsubscribe = scrollY.on('change', schedule);
    document.fonts.ready.then(() => { if (active) measure(); });
    measure();

    return () => {
      active = false;
      source.onload = null;
      assetObserver.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('pointermove', pointerMove);
      window.removeEventListener('pointerleave', pointerLeave);
      unsubscribe();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [reducedMotion, scrollY]);

  return (
    <div ref={overlayRef} className={styles.currentOverlay} aria-hidden="true">
      <canvas ref={canvasRef} className={styles.currentCanvas} />
    </div>
  );
}
