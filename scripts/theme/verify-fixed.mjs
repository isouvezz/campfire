import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const theme = process.argv[2] || 'light';
const out = `/tmp/vfix-${theme}`; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await (await b.newContext({ viewport: { width: 1100, height: 840 }, deviceScaleFactor: 2 })).newPage();
await p.goto('http://localhost:3217/login', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(600);
if (p.url().includes('/login')) {
  await p.fill('input[type=email]', 'instructor@likelion.org');
  await p.fill('input[type=password]', 'password123');
  await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1200);
}
await p.evaluate((t) => localStorage.setItem('theme', t), theme);
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(3500);
await p.addStyleTag({ content: 'nextjs-portal{display:none!important}' });

// 1) emoji picker
try {
  const emojiBtn = await p.$('button[aria-label*="이모"], button[aria-label*="emoji" i], button[title*="이모"]');
  // fallback: 입력창 우측 첫 아이콘 버튼
  const ed = await p.$('.tiptap,[contenteditable="true"]'); if (ed) await ed.click();
  // smile 아이콘 클릭 (입력바)
  const smile = await p.$('form#chat-input-form button:has(svg)');
  if (emojiBtn) await emojiBtn.click(); else if (smile) await smile.click();
  await p.waitForTimeout(1200);
  const picker = await p.$('em-emoji-picker') || await p.$('[class*="emoji"]');
  await p.screenshot({ path: `${out}/emoji.png` });
  console.log('[emoji] captured', !!picker);
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
} catch (e) { console.log('[emoji] err', e.message); }

// 2) mention popup
try {
  const ed = await p.$('.tiptap,[contenteditable="true"]');
  if (ed) { await ed.click(); await p.keyboard.type('@'); await p.waitForTimeout(1200); }
  const pop = await p.$('div.max-h-64');
  if (pop) {
    const cs = await pop.evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, border: getComputedStyle(el).borderColor }));
    console.log('[mention popup]', JSON.stringify(cs));
    await p.screenshot({ path: `${out}/mention.png` });
  } else console.log('[mention] no popup');
  await p.keyboard.press('Escape'); await p.keyboard.press('Control+A'); await p.keyboard.press('Delete');
} catch (e) { console.log('[mention] err', e.message); }

// 3) class settings modal
try {
  await p.click('text=Frontend 부트캠프 7기', { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(500);
  for (const t of ['클래스 설정', '설정', '관리']) { const el = await p.$(`text=${t}`); if (el) { await el.click().catch(() => {}); break; } }
  await p.waitForTimeout(1400);
  await p.screenshot({ path: `${out}/classsettings.png` });
  console.log('[classsettings] captured', p.url());
} catch (e) { console.log('[classsettings] err', e.message); }

await b.close();
console.log('shots in', out);
