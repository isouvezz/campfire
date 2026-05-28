// MediaPipe tasks-vision WASM 런타임을 node_modules → public/models/face-detector/wasm 으로 복사.
// wasm은 ~32MB라 git에 커밋하지 않고(.gitignore) 빌드/설치 시 여기서 복사한다(self-host 유지).
// best-effort: 실패해도 절대 빌드를 깨지 않는다(복사 실패 시 얼굴 검출만 graceful no-op).
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const destDir = join(here, '..', 'public', 'models', 'face-detector', 'wasm');

try {
  const require = createRequire(import.meta.url);
  // exports 제약으로 package.json subpath는 못 쓰므로 메인 엔트리(vision_bundle.mjs)로 패키지 루트를 잡는다.
  const srcDir = join(dirname(require.resolve('@mediapipe/tasks-vision')), 'wasm');
  if (!existsSync(srcDir)) {
    console.warn('[copy-mediapipe-wasm] source not found, skip:', srcDir);
    process.exit(0);
  }
  mkdirSync(destDir, { recursive: true });
  let count = 0;
  for (const file of readdirSync(srcDir)) {
    copyFileSync(join(srcDir, file), join(destDir, file));
    count += 1;
  }
  console.log(`[copy-mediapipe-wasm] copied ${count} files → public/models/face-detector/wasm`);
} catch (err) {
  console.warn('[copy-mediapipe-wasm] skipped (best-effort):', err instanceof Error ? err.message : err);
  process.exit(0);
}
