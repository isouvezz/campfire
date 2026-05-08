#!/usr/bin/env node
// scripts/audit/visual-diff.mjs
// Compare current screenshot of each domain page vs baseline. If no baseline, save current as baseline and report 0%.

import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import fs from 'node:fs';
import path from 'node:path';

const DOMAIN = process.argv[2];
if (!DOMAIN) { console.error('usage'); process.exit(2); }

const domainFile = `plans/domains/${DOMAIN}.md`;
const md = fs.readFileSync(domainFile, 'utf-8');
const fm = md.split('---')[1] || '';
const pkg = (fm.match(/^package:\s*(.+)$/m) || [])[1]?.trim().replace(/['"]/g, '');
const pagesBlock = fm.match(/^pages:\n((?:\s*-\s*.+\n?)*)/m)?.[1] || '';
const pages = pagesBlock.split('\n').map(l => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean);

const PORT = pkg === '@campfire/admin' ? 3002 : 3000;
const BASE = `http://localhost:${PORT}`;
const baselineDir = `scripts/audit/baselines/${DOMAIN}`;
fs.mkdirSync(baselineDir, { recursive: true });

const result = { domain: DOMAIN, pages: [], avgDiffPct: 0 };

const browser = await chromium.launch({ headless: true });
try {
  for (const pagePath of pages) {
    const url = `${BASE}${pagePath}`;
    const safeName = pagePath.replace(/[^a-z0-9]/gi, '_').replace(/^_+|_+$/g, '') || 'root';
    const baselinePath = path.join(baselineDir, `${safeName}.png`);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();

    let diffPct = 0;
    let baselineCreated = false;
    try {
      await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
      const buf = await page.screenshot({ fullPage: false });

      if (!fs.existsSync(baselinePath)) {
        fs.writeFileSync(baselinePath, buf);
        baselineCreated = true;
      } else {
        const baseline = PNG.sync.read(fs.readFileSync(baselinePath));
        const current = PNG.sync.read(buf);
        if (baseline.width === current.width && baseline.height === current.height) {
          const diff = new PNG({ width: baseline.width, height: baseline.height });
          const diffPx = pixelmatch(baseline.data, current.data, diff.data, baseline.width, baseline.height, { threshold: 0.1 });
          diffPct = (diffPx / (baseline.width * baseline.height)) * 100;
        } else {
          diffPct = 100;  // dimension mismatch counts as full diff
        }
      }
    } catch (err) {
      diffPct = 100;
    }
    await ctx.close();
    result.pages.push({ path: pagePath, diffPct, baselineCreated });
  }
} finally {
  await browser.close();
}
result.avgDiffPct = result.pages.reduce((s, p) => s + p.diffPct, 0) / Math.max(1, result.pages.length);
process.stdout.write(JSON.stringify(result, null, 2));
