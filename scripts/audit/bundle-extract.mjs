#!/usr/bin/env node
// scripts/audit/bundle-extract.mjs
// Read .next/build-manifest.json and sum chunk sizes for the domain's pages.

import fs from 'node:fs';
import path from 'node:path';

const DOMAIN = process.argv[2];
const md = fs.readFileSync(`plans/domains/${DOMAIN}.md`, 'utf-8');
const fm = md.split('---')[1] || '';
const pkg = (fm.match(/^package:\s*(.+)$/m) || [])[1]?.trim().replace(/['"]/g, '');
const pagesBlock = fm.match(/^pages:\n((?:\s*-\s*.+\n?)*)/m)?.[1] || '';
const pages = pagesBlock.split('\n').map(l => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean);

const appDir = pkg === '@campfire/admin' ? 'apps/admin' : 'apps/web';
const manifestPath = path.join(appDir, '.next/build-manifest.json');

const result = { domain: DOMAIN, totalKb: 0, pages: [] };
if (!fs.existsSync(manifestPath)) {
  // No build output → can't measure. Return zeros so score doesn't punish first-run.
  result.note = 'no build manifest; run `pnpm --filter <pkg> build` first';
  process.stdout.write(JSON.stringify(result, null, 2));
  process.exit(0);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
const allFiles = manifest.allFiles || {};

// For each domain page, find matching key in manifest.pages and sum file sizes.
for (const pagePath of pages) {
  // Next.js manifest keys are normalized (e.g., /channels/[classId]/[channelId])
  const matchingKey = Object.keys(manifest.pages || {}).find(k => k === pagePath || pagePath.startsWith(k));
  let pageKb = 0;
  if (matchingKey && manifest.pages[matchingKey]) {
    for (const filePath of manifest.pages[matchingKey]) {
      const full = path.join(appDir, '.next', filePath);
      if (fs.existsSync(full)) pageKb += fs.statSync(full).size / 1024;
    }
  }
  result.pages.push({ path: pagePath, kb: Math.round(pageKb * 10) / 10 });
  result.totalKb += pageKb;
}
result.totalKb = Math.round(result.totalKb * 10) / 10;
process.stdout.write(JSON.stringify(result, null, 2));
