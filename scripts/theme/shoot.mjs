// 라이트/다크 테마 시각 검증용 스크린샷 — 독립 Playwright(headless system chrome).
// 사용: node scripts/theme/shoot.mjs <theme: light|dark> <outdir> [path1 path2 ...]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = 'http://localhost:3217';
const EMAIL = 'instructor@likelion.org';
const PASSWORD = 'password123';

const theme = process.argv[2] || 'light';
const outdir = process.argv[3] || '/tmp/shots';
const paths = process.argv.slice(4);
const targets = paths.length ? paths : ['/c/cls-frontend-7/chat/ch-general'];

mkdirSync(outdir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const W = process.env.W ? Number(process.env.W) : 1280;
const H = process.env.H ? Number(process.env.H) : 860;
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, isMobile: W < 600 });
const page = await ctx.newPage();

// 로그인 (이미 인증돼 있으면 스킵)
await page.goto(`${BASE}${targets[0]}`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
if (page.url().includes('/login')) {
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1500);
}

// 테마 설정
await page.evaluate((t) => localStorage.setItem('theme', t), theme);

let i = 0;
for (const p of targets) {
  await page.goto(`${BASE}${p}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const name = `${outdir}/${theme}-${String(i).padStart(2, '0')}.png`;
  await page.screenshot({ path: name, fullPage: false });
  console.log('shot', name, '->', page.url());
  i++;
}

await browser.close();
console.log('done');
