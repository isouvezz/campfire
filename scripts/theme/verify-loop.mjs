import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const out = '/tmp/verify-loop'; mkdirSync(out, { recursive: true });
const W = +(process.env.W || 1366);
const b = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await b.newContext({ viewport: { width: W, height: 900 }, deviceScaleFactor: 1 });
const p = await ctx.newPage();
await p.goto('http://localhost:3217/login', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(600);
if (p.url().includes('/login')) {
  await p.fill('input[type=email]', 'instructor@likelion.org');
  await p.fill('input[type=password]', 'password123');
  await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1200);
}
const chan = 'http://localhost:3217/c/cls-frontend-7/chat/ch-general';
for (const theme of ['dark', 'light']) {
  await p.evaluate((t) => localStorage.setItem('theme', t), theme);
  await p.goto(chan, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(3000);
  await p.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  // inline code in editor → check computed style (dark regression gate)
  const ed = await p.$('.tiptap,[contenteditable="true"]');
  let code = null;
  if (ed) {
    await ed.click();
    await p.keyboard.type('`codeX`');
    await p.waitForTimeout(400);
    code = await p.evaluate(() => {
      const c = document.querySelector('.tiptap code');
      if (!c) return null;
      const s = getComputedStyle(c);
      return { bg: s.backgroundColor, color: s.color };
    });
  }
  // sample some tokens
  const tokens = await p.evaluate(() => {
    const rs = getComputedStyle(document.documentElement);
    const g = (n) => rs.getPropertyValue(n).trim();
    return { canvas: g('--canvas'), background: g('--background'), surface: g('--surface'), border: g('--border') };
  });
  await p.screenshot({ path: `${out}/chat-${theme}.png`, fullPage: false });
  console.log(`[${theme}] inlineCode=`, JSON.stringify(code), 'tokens=', JSON.stringify(tokens));
  // clear editor (best-effort)
  try { if (ed) { await ed.click({ timeout: 2000 }); await p.keyboard.press('Control+A'); await p.keyboard.press('Delete'); } } catch {}
}
await b.close();
console.log('shots in', out);
