'use client';

/*!
 * Adapted from @designcodeio/threeui 1.1.0 LiquidFormBackground.
 * Uses its installed shaders and uniforms with nonblocking link completion.
 * MIT License
 *
 * Copyright (c) 2026 Meng To
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import { useEffect, useRef, type ComponentProps } from 'react';
import { VELOX_FRAGMENT_SHADER, VELOX_VERTEX_SHADER } from '@designcodeio/threeui/lib-dist/shaders/liquid-form/liquidFormShaders.js';

type Props = ComponentProps<typeof import('@designcodeio/threeui/components/LiquidFormBackground').LiquidFormBackground>;

export function LiquidFormBackground({ className = '', ...props }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLCanvasElement>(null);
  const settings = {
    speed: 1, morph: 1, noiseScale: 1, mouseAmount: 0.15, metal: 1, camera: 5.5,
    tintHue: 220, tintAmount: 0, ...props,
  };
  const current = useRef(settings);
  useEffect(() => {
    current.current = settings;
  });

  useEffect(() => {
    const root = container.current;
    const canvas = surface.current;
    if (!root || !canvas) return;
    // The only draw is a fullscreen strip with no depth testing.
    const gl = canvas.getContext('webgl', { alpha: false, depth: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) return;

    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    const vertex = gl.createShader(gl.VERTEX_SHADER);
    const fragment = gl.createShader(gl.FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) {
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      gl.deleteProgram(program);
      return;
    }

    gl.shaderSource(vertex, VELOX_VERTEX_SHADER);
    gl.shaderSource(fragment, VELOX_FRAGMENT_SHADER);
    gl.compileShader(vertex);
    gl.compileShader(fragment);
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);

    let frame = 0;
    let stopDrawing: (() => void) | undefined;
    const finishLink = () => {
      frame = 0;
      if (gl.isContextLost()) return;
      // LINK_STATUS and uniform/attribute lookups can block until the GPU finishes.
      if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
        frame = requestAnimationFrame(finishLink);
        return;
      }
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
      const buffer = gl.createBuffer();
      if (!buffer) return;
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, 'a_pos');
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      const uniform = (name: string) => gl.getUniformLocation(program, 'u_' + name);
      const locations = {
        resolution: uniform('res'), time: uniform('time'), mouse: uniform('mouse'),
        morph: uniform('morph'), noise: uniform('noise_scale'), amount: uniform('mouse_amount'),
        metal: uniform('metal'), camera: uniform('camera'),
      };
      let targetX = 0, targetY = 0, x = 0, y = 0;
      let visible = true;
      const start = performance.now();
      const resize = () => {
        const box = root.getBoundingClientRect();
        const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
        const width = Math.max(1, Math.round(box.width * ratio));
        const height = Math.max(1, Math.round(box.height * ratio));
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        gl.viewport(0, 0, width, height);
      };
      const move = (event: PointerEvent) => {
        const box = canvas.getBoundingClientRect();
        targetX = (event.clientX - box.left) / Math.max(1, box.width) * 2 - 1;
        targetY = -((event.clientY - box.top) / Math.max(1, box.height) * 2 - 1);
      };
      const draw = (time: number) => {
        frame = 0;
        if (!visible || document.hidden || gl.isContextLost()) return;
        const values = current.current;
        x += (targetX - x) * 0.05;
        y += (targetY - y) * 0.05;
        gl.uniform2f(locations.resolution, canvas.width, canvas.height);
        gl.uniform1f(locations.time, (time - start) * 0.001 * values.speed);
        gl.uniform2f(locations.mouse, x, y);
        gl.uniform1f(locations.morph, values.morph);
        gl.uniform1f(locations.noise, values.noiseScale);
        gl.uniform1f(locations.amount, values.mouseAmount);
        gl.uniform1f(locations.metal, values.metal);
        gl.uniform1f(locations.camera, values.camera);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        frame = requestAnimationFrame(draw);
      };
      const sync = () => {
        if (visible && !document.hidden) {
          if (!frame) frame = requestAnimationFrame(draw);
        } else {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      };
      const size = new ResizeObserver(resize);
      const intersection = new IntersectionObserver(([entry]) => {
        visible = entry?.isIntersecting ?? true;
        sync();
      });
      size.observe(root);
      intersection.observe(root);
      canvas.addEventListener('pointermove', move, { passive: true });
      document.addEventListener('visibilitychange', sync);
      resize();
      sync();
      stopDrawing = () => {
        size.disconnect();
        intersection.disconnect();
        canvas.removeEventListener('pointermove', move);
        document.removeEventListener('visibilitychange', sync);
        gl.deleteBuffer(buffer);
      };
    };
    finishLink();
    return () => {
      cancelAnimationFrame(frame);
      stopDrawing?.();
      gl.deleteProgram(program);
    };
  }, []);

  const filter = settings.tintAmount > 0
    ? `sepia(${settings.tintAmount}) saturate(${1 + settings.tintAmount * 5}) hue-rotate(${settings.tintHue - 35}deg)`
    : undefined;
  return <div className={`threeui-background liquid-form ${className}`} ref={container}>
    <canvas ref={surface} style={{ filter }} />
  </div>;
}
