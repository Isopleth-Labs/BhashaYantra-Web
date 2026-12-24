import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { sites } from '@openai/sites-vite-plugin';
import tailwindcss from '@tailwindcss/postcss';
import vinext from 'vinext';
import { defineConfig } from 'vite';
import hostingConfig from './.openai/hosting.json';

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  '00000000-0000-4000-8000-000000000000';

const { d1, r2 } = hostingConfig;

// ThreeUI exports its component, but keeps the shader constants internal.
// Resolve the installed copy so the two paths cannot drift to different artwork.
const threeUi = dirname(createRequire(import.meta.url).resolve('@designcodeio/threeui/package.json'));

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === 'seatbelt';

const localBindingConfig = {
  main: 'vinext/server/app-router-entry',
  compatibility_flags: ['nodejs_compat'],
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: 'site-creator-d1',
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: 'site-creator-r2',
        },
      ]
    : [],
};

export default defineConfig(async ({ command, isPreview }) => {
  // Windows workerd development can leave Vinext server-component requests
  // pending. The Node development runner serves the same source and HMR.
  const useNodeDevelopment = process.platform === 'win32' && command === 'serve' && !isPreview;
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= 'false';
  process.env.WRANGLER_LOG_PATH ??= '.wrangler/logs';
  process.env.MINIFLARE_REGISTRY_PATH ??= '.wrangler/registry';

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const worker = useNodeDevelopment ? [] : (await import('@cloudflare/vite-plugin')).cloudflare({
    viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
    config: localBindingConfig,
  });

  return {
    resolve: {
      alias: {
        '@designcodeio/threeui/lib-dist/shaders/liquid-form/liquidFormShaders.js': join(threeUi, 'lib-dist/shaders/liquid-form/liquidFormShaders.js'),
      },
    },
    ...(useNodeDevelopment ? {
      cacheDir: 'node_modules/.vite-bhashayantra-dev',
      optimizeDeps: { holdUntilCrawlEnd: false },
    } : {}),
    css: { postcss: { plugins: [tailwindcss()] } },
    build: {
      rolldownOptions: { output: { comments: { legal: true } } },
    },
    server: {
      // Vite enables browser-console forwarding automatically when it detects
      // an AI coding agent. During a dev-server reconnect that forwarding can
      // run before the HMR WebSocket exists and recursively trigger the error
      // overlay (`Cannot read properties of undefined (reading 'send')`).
      forwardConsole: false,
      // The actual desktop UI is an isolated browser document, not Vinext SSR.
      proxy: {
        '/workstation': { target: 'http://127.0.0.1:5174', ws: true },
      },
      watch: {
        ignored: ['**/experiences/workstation/**', '**/public/workstation/**', '**/backend/**'],
        ...(isCodexSeatbeltSandbox ? { useFsEvents: false, usePolling: true } : {}),
      },
    },
    plugins: [vinext(), sites(), worker],
  };
});
