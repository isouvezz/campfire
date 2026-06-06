import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

// 다크값이 원본과 동일한 1:1 매핑만. 뒤에 '/'(투명도)가 오면 치환 안 함: (?![\w/])
const MAP = [
  [/\bbg-\[#202225\](?![\w/])/g, 'bg-background'],
  [/\bbg-\[#313338\](?![\w/])/g, 'bg-surface'],
  [/\bbg-\[#2b2d31\](?![\w/])/g, 'bg-surface-raised'],
  [/\bborder-\[#1e1f22\](?![\w/])/g, 'border-border'],
  [/\btext-zinc-100(?![\w/])/g, 'text-foreground'],
  [/\btext-zinc-400(?![\w/])/g, 'text-muted-foreground'],
  [/\bhover:bg-zinc-800(?![\w/])/g, 'hover:bg-hover'],
];

const files = execSync('git ls-files "apps/web/src/**/*.tsx"', { encoding: 'utf8' })
  .split('\n').filter(Boolean);

let changed = 0, total = 0;
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  let out = src, hits = 0;
  for (const [re, to] of MAP) out = out.replace(re, () => { hits++; return to; });
  if (out !== src) { writeFileSync(f, out); changed++; total += hits; }
}
console.log(`changed ${changed} files, ${total} replacements`);
