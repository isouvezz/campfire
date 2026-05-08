#!/usr/bin/env node
// scripts/audit/playwright-probe.mjs
// For each page listed in the domain MD, navigate, collect console errors and DOM hash.
// Output: JSON to stdout.

import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DOMAIN = process.argv[2];
if (!DOMAIN) {
  console.error('Usage: playwright-probe.mjs <domain>');
  process.exit(2);
}

// Read domain frontmatter for `pages` and `package`
const domainFile = `plans/domains/${DOMAIN}.md`;
const md = fs.readFileSync(domainFile, 'utf-8');
const fm = md.split('---')[1] || '';
const pkg = (fm.match(/^package:\s*(.+)$/m) || [])[1]?.trim().replace(/['"]/g, '');
const pagesBlock = fm.match(/^pages:\n((?:\s*-\s*.+\n?)*)/m)?.[1] || '';
const pages = pagesBlock.split('\n').map(l => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean);

const PORT = pkg === '@campfire/admin' ? 3002 : 3000;
const BASE = `http://localhost:${PORT}`;

const result = {
  domain: DOMAIN,
  baseUrl: BASE,
  pages: [],
  totalConsoleErrors: 0,
  totalNavigateFailures: 0,
};

const browser = await chromium.launch({ headless: true });
try {
  for (const pagePath of pages) {
    const consoleErrors = [];
    let navOk = false;
    let domHash = null;
    const url = `${BASE}${pagePath}`;
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => consoleErrors.push(err.message));
    try {
      await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
      navOk = true;
      const html = await page.content();
      domHash = crypto.createHash('sha1').update(html).digest('hex').slice(0, 16);
    } catch (err) {
      consoleErrors.push(`navigation: ${err.message}`);
    }
    await ctx.close();
    if (!navOk) result.totalNavigateFailures++;
    result.totalConsoleErrors += consoleErrors.length;
    result.pages.push({ path: pagePath, navOk, consoleErrors, domHash });
  }
} finally {
  await browser.close();
}

process.stdout.write(JSON.stringify(result, null, 2));
