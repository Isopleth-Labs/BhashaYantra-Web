'use client';

import { useEffect, useRef, type ReactNode } from 'react';

type ScrollCraftApi = {
  layout: () => void;
  destroy: () => void;
};

declare global {
  interface Window {
    ScrollCraft?: {
      mount: (root: HTMLElement, options?: { lerp?: number }) => ScrollCraftApi;
      instances: ScrollCraftApi[];
    };
  }
}

const runtimeSource = '/scrollcraft/scrollcraft.js';

function rememberScriptResult(event: Event) {
  const script = event.currentTarget as HTMLScriptElement;
  script.dataset.scrollcraftStatus = event.type === 'load' ? 'loaded' : 'failed';
}

export function ScrollCraftRuntime({ children }: { children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    let cancelled = false;
    let instance: ScrollCraftApi | undefined;
    let layoutFrame: number | undefined;
    let script = document.querySelector<HTMLScriptElement>(`script[src="${runtimeSource}"]`);
    // A failed request must not leave future visits waiting on a spent load event.
    if (!window.ScrollCraft && script && ['failed', 'loaded'].includes(script.dataset.scrollcraftStatus ?? '')) {
      script.remove();
      script = null;
    }

    const mount = () => {
      if (cancelled || !window.ScrollCraft || root.dataset.scrollcraftMounted === 'true') return;
      instance = window.ScrollCraft.mount(root, { lerp: 0.18 });
      root.dataset.scrollcraftMounted = 'true';
      layoutFrame = requestAnimationFrame(() => {
        if (!cancelled) instance?.layout();
      });
    };

    if (window.ScrollCraft) {
      mount();
    } else if (script) {
      script.addEventListener('load', mount, { once: true });
    } else {
      script = document.createElement('script');
      script.src = runtimeSource;
      script.async = true;
      script.dataset.scrollcraftRuntime = 'true';
      script.dataset.scrollcraftStatus = 'loading';
      // These root-free status listeners survive a component unmount so a later
      // visit can retry a failed request instead of retaining an unmounted root.
      script.addEventListener('load', rememberScriptResult, { once: true });
      script.addEventListener('error', rememberScriptResult, { once: true });
      script.addEventListener('load', mount, { once: true });
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      script?.removeEventListener('load', mount);
      if (layoutFrame !== undefined) cancelAnimationFrame(layoutFrame);
      if (instance) {
        instance.destroy();
        delete root.dataset.scrollcraftMounted;
      }
    };
  }, []);

  return <div ref={rootRef} className="contents">{children}</div>;
}

