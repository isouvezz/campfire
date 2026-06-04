import { build } from 'esbuild';
import { cpSync } from 'node:fs';

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron', 'electron-updater', 'electron-window-state'],
  sourcemap: true,
  logLevel: 'info',
};

await build({ ...common, entryPoints: ['src/main/index.ts'], outfile: 'dist/main.js' });
// preload: keep electron external; everything else bundled inline for sandbox compatibility
await build({
  ...common,
  entryPoints: ['src/preload/bridge.ts'],
  outfile: 'dist/preload.js',
  external: ['electron'],
});
// 화면공유 피커 모달 preload
await build({
  ...common,
  entryPoints: ['src/preload/picker.ts'],
  outfile: 'dist/picker-preload.js',
  external: ['electron'],
});
// 정적 렌더러 자산(error.html 등)을 dist로 복사.
cpSync('src/renderer', 'dist/renderer', { recursive: true });
