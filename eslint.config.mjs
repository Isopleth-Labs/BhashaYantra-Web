import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Third-party fork bytes are verified by provenance/regression tests; retain
  // the full existing Next/React/TypeScript rules for first-party source.
  globalIgnores([
    '.next/**', 'dist/**', 'out/**', 'build/**', '.vinext/**', '.wrangler/**',
    'next-env.d.ts', 'vendor/**',
    // Preserve local, historical QA builds without treating their copied
    // runtime snapshots as live application source.
    'scrollcraft/builds/**', 'lab/**',
    'experiences/workstation/dist/**', 'public/workstation/**',
    // Supabase CLI generates private runtime state outside reviewed source.
    'backend/supabase/.temp/**', 'backend/supabase/.branches/**', 'backend/supabase/snippets/**',
  ]),
  {
    files: ['backend/supabase/functions/**/*.ts'],
    languageOptions: { globals: { Deno: 'readonly' } },
  },
  {
    files: ['experiences/workstation/**/*.{ts,tsx}'],
    // These Next-only rules do not apply inside the separate browser SPA.
    rules: { '@next/next/no-img-element': 'off', '@next/next/no-html-link-for-pages': 'off' },
  },
]);

export default eslintConfig;
