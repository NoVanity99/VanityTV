import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, repoRoot, '');
  // Smart TVs ship old Chromium builds, so the compile target is configurable.
  const target = (env.VANITYTV_BUILD_TARGET || 'chrome68')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  return {
    // Relative asset paths so the build also works from file:// (TV packages).
    base: './',
    envDir: repoRoot,
    plugins: [react()],
    define: { __APP_VERSION__: JSON.stringify(env.VANITYTV_VERSION || pkg.version) },
    build: { target, cssTarget: target },
  };
});
