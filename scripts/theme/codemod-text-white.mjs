// 중성 배경 위 text-white → text-foreground-strong (다크값=#fff로 원본 보존, 라이트서 가시).
// 컬러 배경(orange/red/green/campfire/f04747 등) 위 text-white는 흰색 유지.
// 휴리스틱: 각 text-white 출현 주변 동일 className 윈도우(±140자)에 컬러배경 토큰 있으면 스킵.
import { readFileSync, writeFileSync } from 'node:fs';

const files = process.argv.slice(2);
const COLOR_BG = /bg-(orange|red|green|blue|amber|rose|emerald|sky|indigo|purple|yellow|pink|campfire|teal|cyan|lime)|bg-\[#(f0|d8|f4|ff[0-9a-f]{2}00|22c|34|ef|dc|16a)|from-(orange|red|campfire|amber)|bg-gradient|bg-\[#f04747\]|bg-\[#d83c3c\]/i;
const TW = /\b((?:hover:|group-hover:|focus:|active:|peer-hover:)?)text-white\b/g;

let total = 0;
for (const f of files) {
  let src;
  try { src = readFileSync(f, 'utf8'); } catch { continue; }
  const out = src.replace(TW, (m, variant, offset, str) => {
    const win = str.slice(Math.max(0, offset - 140), offset + 140);
    if (COLOR_BG.test(win)) return m;           // 컬러배경 위 → 유지
    total++;
    return `${variant}text-foreground-strong`;
  });
  if (out !== src) writeFileSync(f, out);
}
console.log(`text-white→foreground-strong: ${total} replacements over ${files.length} files`);
