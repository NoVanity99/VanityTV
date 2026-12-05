// Copies the built web app into this package so Electron can bundle it.
import { cpSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../../web/dist', import.meta.url));
const to = fileURLToPath(new URL('../web', import.meta.url));

if (!existsSync(from)) {
  console.error('packages/web/dist is missing. Run "pnpm build" first.');
  process.exit(1);
}
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
console.log(`Copied web build to ${to}`);
