// 투명도 리터럴 토큰화 — 채널RGB 전환으로 token/opacity가 작동하므로,
// 라이트에서 다크로 남던 중성 투명도 리터럴(bg-zinc-700/50 등)을 토큰으로.
// 다크 정확값(토큰 다크 = 원본 hex)인 EXACT 매치만. 무대(stage) 디렉토리는 제외.
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const EXCLUDE = [
  'features/video/', 'features/voice/', 'features/lounge/', 'features/call/',
  'features/camera/components/CameraPiP', 'features/camera/components/MobileCall',
];

// [정규식, 치환] — 색 뒤에 '/'(투명도)가 오는 경우만(룩어헤드). 접두사($1) 보존.
const RULES = [
  [/((?:hover:|focus:|group-hover:|active:)?bg-)zinc-800(?=\/)/g, '$1hover'],
  [/((?:hover:|focus:|group-hover:|active:)?bg-)zinc-700(?=\/)/g, '$1control'],
  [/((?:hover:|focus:|group-hover:|active:)?bg-)zinc-600(?=\/)/g, '$1control-strong'],
  [/((?:hover:|focus:|group-hover:|active:)?bg-)zinc-900(?=\/)/g, '$1modal'],
  [/((?:hover:|focus:|group-hover:|active:)?bg-)zinc-950(?=\/)/g, '$1modal-deep'],
  [/((?:hover:|focus:|group-hover:|active:)?bg-)\[#2c2e35\](?=\/)/g, '$1surface-panel'],
  [/((?:hover:|focus:|group-hover:|active:)?bg-)\[#232428\](?=\/)/g, '$1popover'],
  [/((?:hover:|focus:|group-hover:|active:)?bg-)\[#40444b\](?=\/)/g, '$1input-bg'],
  [/((?:hover:|focus:|group-hover:|active:)?bg-)\[#1e1f22\](?=\/)/g, '$1code-bg'],
  [/((?:hover:|focus:|group-hover:|active:)?bg-)\[#2b2d31\](?=\/)/g, '$1surface-raised'],
  [/((?:hover:|focus:|group-hover:|active:)?bg-)\[#313338\](?=\/)/g, '$1surface'],
  [/((?:hover:|focus:|group-hover:|active:)?bg-)\[#202225\](?=\/)/g, '$1background'],
  [/((?:hover:|focus:)?border-)zinc-700(?=\/)/g, '$1control'],
  [/((?:hover:|focus:)?border-)zinc-600(?=\/)/g, '$1control-strong'],
  [/((?:hover:|focus:)?border-)\[#202225\](?=\/)/g, '$1border-strong'],
  [/ring-zinc-700(?=\/)/g, 'ring-control'],
  [/divide-zinc-700(?=\/)/g, 'divide-control'],
  [/((?:hover:|focus:|group-hover:)?text-)zinc-400(?=\/)/g, '$1muted-foreground'],
  [/((?:hover:|focus:|group-hover:)?text-)zinc-500(?=\/)/g, '$1subtle-foreground'],
  [/((?:hover:|focus:|group-hover:)?text-)zinc-300(?=\/)/g, '$1hover-foreground'],
  [/((?:hover:|focus:|group-hover:)?text-)zinc-200(?=\/)/g, '$1foreground-bright'],
];

const files = execSync('git diff --name-only origin/main -- "apps/web/src/**/*.tsx"', { encoding: 'utf8' })
  .split('\n').filter(Boolean)
  .filter((f) => !EXCLUDE.some((ex) => f.includes(ex)));

let changed = 0, total = 0;
for (const f of files) {
  let src;
  try { src = readFileSync(f, 'utf8'); } catch { continue; }
  let out = src;
  for (const [re, to] of RULES) {
    out = out.replace(re, (...args) => {
      total++;
      const g1 = typeof args[1] === 'string' ? args[1] : '';
      return to.replace('$1', g1);
    });
  }
  if (out !== src) { writeFileSync(f, out); changed++; }
}
console.log(`changed ${changed} files, ${total} replacements`);
