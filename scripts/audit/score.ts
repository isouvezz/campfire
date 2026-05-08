// scripts/audit/score.ts
// Compute a 0-100 score from collected metrics, write to scoreboard.json, exit 0/1.

import fs from 'node:fs';
import path from 'node:path';

export interface Metrics {
  typecheckErrors: number;
  lintErrors: number;
  lintWarnings: number;
  runtimeConsoleErrors: number;
  coveragePct: number;       // 0-100
  visualDiffPct: number;     // 0-100
  subjectiveScore: number;   // 0-100, optional
}

const WEIGHTS = {
  typecheck: 0.25,
  lint: 0.15,
  runtime: 0.25,
  coverage: 0.15,
  visual: 0.10,
  subjective: 0.10,
} as const;

export function computeScore(m: Metrics): number {
  const tc = Math.max(0, 100 - m.typecheckErrors * 10);
  const lint = Math.max(0, 100 - m.lintErrors * 5 - m.lintWarnings * 2);
  const rt = Math.max(0, 100 - m.runtimeConsoleErrors * 20);
  const cov = m.coveragePct >= 90 ? 100 : (m.coveragePct / 90) * 100;
  const visual = Math.max(0, 100 - m.visualDiffPct * 1);
  const subj = m.subjectiveScore;

  return (
    tc * WEIGHTS.typecheck +
    lint * WEIGHTS.lint +
    rt * WEIGHTS.runtime +
    cov * WEIGHTS.coverage +
    visual * WEIGHTS.visual +
    subj * WEIGHTS.subjective
  );
}

// CLI mode
if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , domain, mode, outDir] = process.argv;
  if (!domain || !outDir) {
    console.error('Usage: tsx score.ts <domain> <mode> <out-dir>');
    process.exit(2);
  }
  const repoRoot = path.resolve(process.cwd());
  const scoreboardPath = path.join(repoRoot, 'plans/scoreboard.json');
  const board = fs.existsSync(scoreboardPath)
    ? JSON.parse(fs.readFileSync(scoreboardPath, 'utf-8'))
    : { domains: {} };

  // Parse metrics from outDir files (best-effort, missing → defaults)
  const lint = readJson(path.join(outDir, 'lint.json'), []);
  const lintErrors = Array.isArray(lint) ? lint.reduce((s: number, f: any) => s + (f.errorCount || 0), 0) : 0;
  const lintWarnings = Array.isArray(lint) ? lint.reduce((s: number, f: any) => s + (f.warningCount || 0), 0) : 0;
  const tscOut = readText(path.join(outDir, 'tsc.txt'));
  const typecheckErrors = (tscOut.match(/error TS\d+:/g) || []).length;
  const runtime = readJson(path.join(outDir, 'runtime.json'), { totalConsoleErrors: 0 });
  const coveragePct = extractCoveragePct(path.join(repoRoot, getPackageDir(domain), '.coverage/coverage.json'));
  const visual = readJson(path.join(outDir, 'visual.json'), { avgDiffPct: 0 });

  // Subjective score: if Claude wrote it to outDir/subjective.json, use it; else assume 70 (neutral).
  const subj = readJson(path.join(outDir, 'subjective.json'), { score: 70 });

  const metrics: Metrics = {
    typecheckErrors,
    lintErrors,
    lintWarnings,
    runtimeConsoleErrors: runtime.totalConsoleErrors || 0,
    coveragePct,
    visualDiffPct: visual.avgDiffPct || 0,
    subjectiveScore: subj.score ?? 70,
  };
  const newScore = computeScore(metrics);

  const prev = board.domains[domain]?.currentScore ?? 0;
  const target = board.domains[domain]?.targetScore ?? 80;
  board.domains[domain] = {
    currentScore: Math.round(newScore * 10) / 10,
    targetScore: target,
    metrics,
    history: [
      ...(board.domains[domain]?.history ?? []).slice(-19),
      { ts: new Date().toISOString(), score: Math.round(newScore * 10) / 10, metrics },
    ],
  };

  // In baseline mode just write & exit 0 unconditionally.
  fs.writeFileSync(scoreboardPath, JSON.stringify(board, null, 2));

  if (mode === '--baseline') {
    console.log(`[score] ${domain}: baseline ${board.domains[domain].currentScore}`);
    process.exit(0);
  }

  console.log(`[score] ${domain}: ${prev} -> ${board.domains[domain].currentScore}`);
  process.exit(newScore > prev ? 0 : 1);
}

function readJson(p: string, fallback: any): any {
  try { return JSON.parse(fs.readFileSync(p, 'utf-8')); } catch { return fallback; }
}
function readText(p: string): string {
  try { return fs.readFileSync(p, 'utf-8'); } catch { return ''; }
}
function getPackageDir(domain: string): string {
  // Read domain MD to get the package, then map to dir.
  try {
    const md = fs.readFileSync(`plans/domains/${domain}.md`, 'utf-8');
    const pkg = (md.split('---')[1] || '').match(/^package:\s*(.+)$/m)?.[1].replace(/['"]/g, '').trim();
    if (pkg === '@campfire/admin') return 'apps/admin';
    if (pkg === '@campfire/api') return 'apps/api';
    return 'apps/web';
  } catch { return 'apps/web'; }
}
function extractCoveragePct(coverageJsonPath: string): number {
  try {
    const cov = JSON.parse(fs.readFileSync(coverageJsonPath, 'utf-8'));
    const lineSummary = cov.total?.lines;
    return lineSummary?.pct ?? 0;
  } catch { return 0; }
}
