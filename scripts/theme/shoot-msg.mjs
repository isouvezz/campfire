// 메시지 호버 툴바 + 스레드 패널 캡처. node scripts/theme/shoot-msg.mjs <theme> <out>
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const BASE = 'http://localhost:3217';
const theme = process.argv[2] || 'light';
const out = process.argv[3] || '/tmp/msg';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
await page.goto(`${BASE}/c/cls-frontend-7/chat/ch-general`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
if (page.url().includes('/login')) {
  await page.fill('input[type="email"]', 'instructor@likelion.org');
  await page.fill('input[type="password"]', 'password123');
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 }).catch(()=>{});
}
await page.evaluate((t) => localStorage.setItem('theme', t), theme);
await page.goto(`${BASE}/c/cls-frontend-7/chat/ch-general`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
// 메시지 위에 호버 → 툴바 노출
const msg = page.getByText('과제 PR 올렸습니다', { exact: false }).first();
await msg.scrollIntoViewIfNeeded().catch(()=>{});
await msg.hover().catch((e)=>console.log('hover',e.message));
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}/${theme}-hover-toolbar.png` });
// 답글/스레드 버튼 클릭 시도 (aria-label 후보)
for (const sel of ['button[aria-label*="스레드"]','button[aria-label*="답글"]','button[aria-label*="댓글"]','button[title*="스레드"]']) {
  const b = page.locator(sel).first();
  if (await b.count() && await b.isVisible().catch(()=>false)) { await b.click().catch(()=>{}); break; }
}
await page.waitForTimeout(1800);
await page.screenshot({ path: `${out}/${theme}-thread.png` });
console.log('done');
await browser.close();
