// 시나리오별 캡처 (모달/팝업 포함). node scripts/theme/shoot-scenes.mjs <theme> <outdir>
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = 'http://localhost:3217';
const theme = process.argv[2] || 'light';
const outdir = process.argv[3] || '/tmp/scenes';
mkdirSync(outdir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();

await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.fill('input[type="email"]', 'instructor@likelion.org');
await page.fill('input[type="password"]', 'password123');
await page.click('button[type="submit"]');
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 }).catch(() => {});
await page.evaluate((t) => localStorage.setItem('theme', t), theme);
await page.waitForTimeout(800);

const CHAT = '/c/cls-frontend-7/chat/ch-general';
async function snap(name) { await page.screenshot({ path: `${outdir}/${theme}-${name}.png` }); console.log('shot', name); }
async function go(p) { await page.goto(`${BASE}${p}`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2200); }
async function clickText(t) { const el = page.getByText(t, { exact: false }).first(); await el.click({ timeout: 4000 }).catch((e)=>console.log('click fail',t,e.message)); await page.waitForTimeout(1200); }

// 1. 멤버 패널
await go(CHAT);
await page.click('button[aria-label="멤버 목록"]', { timeout: 4000 }).catch(()=>{});
await page.waitForTimeout(1000); await snap('member-panel');

// 2. 프로필 설정 모달
await go(CHAT);
await page.click('button[aria-label="멤버 목록"]').catch(()=>{});
await page.locator('button', { hasText: '온라인' }).first().click({ timeout: 4000 }).catch(()=>{});
await page.waitForTimeout(600);
await page.getByText('프로필 설정', { exact: false }).first().click({ timeout: 4000 }).catch(()=>{});
await page.waitForTimeout(1000); await snap('profile-settings');

// 3. 검색 모달 (Cmd+K)
await go(CHAT);
await page.keyboard.press('Meta+k').catch(()=>{});
await page.waitForTimeout(1000); await snap('search-modal');
await page.keyboard.press('Escape').catch(()=>{});

// 4. 알림 설정 메뉴
await go(CHAT);
await page.click('button[aria-label="알림 설정"]', { timeout: 4000 }).catch(()=>{});
await page.waitForTimeout(800); await snap('notif-menu');

// 5. 새 메시지(DM) 모달
await go(CHAT);
await page.click('button[aria-label="새 메시지"]', { timeout: 4000 }).catch(()=>{});
await page.waitForTimeout(900); await snap('new-dm');

await browser.close();
console.log('done');
