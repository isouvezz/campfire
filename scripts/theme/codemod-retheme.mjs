// 머지 후 재테마: origin 채택 파일의 하드코딩 색 → 토큰 (다크값=원본, 다크 무회귀).
// 인자로 받은 파일들에만 적용. text-white/bg-black/상태색/무대는 건드리지 않음.
import { readFileSync, writeFileSync } from 'node:fs';

const files = process.argv.slice(2);

// 불투명 + 투명도(/NN, /[..]) 공용. 색 뒤 경계 보존.
const RULES = [
  // 패널 hex 배경
  [/\b((?:hover:|focus:|group-hover:|active:)?bg-)\[#202225\]/g, '$1background'],
  [/\b((?:hover:|focus:|group-hover:|active:)?bg-)\[#313338\]/g, '$1surface'],
  [/\b((?:hover:|focus:|group-hover:|active:)?bg-)\[#2b2d31\]/g, '$1surface-raised'],
  [/\b((?:hover:|focus:|group-hover:|active:)?bg-)\[#2c2e35\]/g, '$1surface-panel'],
  [/\b((?:hover:|focus:|group-hover:|active:)?bg-)\[#232428\]/g, '$1popover'],
  [/\b((?:hover:|focus:|group-hover:|active:)?bg-)\[#1e1f22\]/g, '$1code-bg'],
  [/\b((?:hover:|focus:|group-hover:|active:)?bg-)\[#40444b\]/g, '$1input-bg'],
  // zinc 배경
  [/\b((?:hover:|focus:|group-hover:|active:)?bg-)zinc-950\b/g, '$1modal-deep'],
  [/\b((?:hover:|focus:|group-hover:|active:)?bg-)zinc-900\b/g, '$1modal'],
  [/\b((?:hover:|focus:|group-hover:|active:)?bg-)zinc-800\b/g, '$1hover'],
  [/\b((?:hover:|focus:|group-hover:|active:)?bg-)zinc-700\b/g, '$1control'],
  [/\b((?:hover:|focus:|group-hover:|active:)?bg-)zinc-600\b/g, '$1control-strong'],
  // 보더
  [/\b((?:hover:|focus:)?border-)\[#202225\]/g, '$1border-strong'],
  [/\b((?:hover:|focus:)?border-)\[#2c2e35\]/g, '$1surface-panel'],
  [/\b((?:hover:|focus:)?border-)zinc-700\b/g, '$1control'],
  [/\b((?:hover:|focus:)?border-)zinc-600\b/g, '$1control-strong'],
  [/\bring-zinc-700\b/g, 'ring-control'],
  [/\bdivide-zinc-700\b/g, 'divide-control'],
  // 텍스트
  [/\b((?:hover:|focus:|group-hover:)?text-)zinc-100\b/g, '$1foreground'],
  [/\b((?:hover:|focus:|group-hover:)?text-)zinc-200\b/g, '$1foreground-bright'],
  [/\b((?:hover:|focus:|group-hover:)?text-)zinc-300\b/g, '$1hover-foreground'],
  [/\b((?:hover:|focus:|group-hover:)?text-)zinc-400\b/g, '$1muted-foreground'],
  [/\b((?:hover:|focus:|group-hover:)?text-)zinc-500\b/g, '$1subtle-foreground'],
  [/\b((?:hover:|focus:|group-hover:)?text-)zinc-600\b/g, '$1faint-foreground'],
  // placeholder
  [/\bplaceholder-zinc-600\b/g, 'placeholder-faint-foreground'],
  [/\bplaceholder-zinc-500\b/g, 'placeholder-subtle-foreground'],
  [/\bplaceholder:text-zinc-500\b/g, 'placeholder:text-subtle-foreground'],
];

let total = 0;
for (const f of files) {
  let src;
  try { src = readFileSync(f, 'utf8'); } catch { continue; }
  let out = src;
  for (const [re, to] of RULES) {
    out = out.replace(re, (...a) => { total++; const g1 = typeof a[1] === 'string' ? a[1] : ''; return to.replace('$1', g1); });
  }
  if (out !== src) writeFileSync(f, out);
}
console.log(`retheme: ${total} replacements over ${files.length} files`);
