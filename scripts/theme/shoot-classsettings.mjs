import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const BASE = 'http://localhost:3217';
const theme = process.argv[2] || 'light';
const out = process.argv[3] || '/tmp/cs';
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
await page.waitForTimeout(2000);
// 클래스 드롭다운 열기
await page.locator('button', { hasText: 'Frontend 부트캠프' }).first().click({ timeout: 5000 }).catch((e)=>console.log('dd',e.message));
await page.waitForTimeout(700);
await page.screenshot({ path: `${out}/${theme}-dropdown.png` });
// 설정 항목 클릭
for (const t of ['클래스 설정', '설정', '관리']) {
  const el = page.getByText(t, { exact: false }).first();
  if (await el.count() && await el.isVisible().catch(()=>false)) { await el.click().catch(()=>{}); break; }
}
await page.waitForTimeout(2000);
await page.screenshot({ path: `${out}/${theme}-classsettings.png` });
console.log('done', page.url());
await browser.close();
