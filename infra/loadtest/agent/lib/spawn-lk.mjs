import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * lk perf load-test를 fork.
 * @param {object} opts
 * @param {string} opts.lkBin
 * @param {string} opts.url
 * @param {string} opts.apiKey
 * @param {string} opts.apiSecret
 * @param {string} opts.roomName
 * @param {number} opts.publisherCount
 * @param {boolean} opts.videoEnabled
 * @param {number} opts.durationSec
 * @param {string} opts.logDir
 * @param {string} opts.jobId
 * @returns {{pid: number, logPath: string, child: ChildProcess}}
 */
export function spawnLkPerf(opts) {
  mkdirSync(opts.logDir, { recursive: true });
  const logPath = join(opts.logDir, `${opts.jobId}.log`);
  const out = createWriteStream(logPath, { flags: 'a' });

  const args = [
    'perf', 'load-test',
    '--url', opts.url,
    '--api-key', opts.apiKey,
    '--api-secret', opts.apiSecret,
    '--room', opts.roomName,
    '--audio-publishers', String(opts.publisherCount),
    '--video-publishers', String(opts.videoEnabled ? opts.publisherCount : 0),
    '--subscribers', '0',
    '--duration', `${opts.durationSec}s`,
    '--num-per-second', '10',
    '--layout', 'grid',
    '--video-resolution', 'medium',
  ];

  out.write(`\n=== ${new Date().toISOString()} job=${opts.jobId} room=${opts.roomName} N=${opts.publisherCount} video=${opts.videoEnabled} duration=${opts.durationSec}s ===\n`);

  const child = spawn(opts.lkBin, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });
  child.stdout.pipe(out, { end: false });
  child.stderr.pipe(out, { end: false });
  child.on('close', (code, signal) => {
    out.write(`\n=== exit code=${code} signal=${signal} ts=${new Date().toISOString()} ===\n`);
    out.end();
  });
  child.on('error', (err) => {
    out.write(`\n=== spawn error: ${err.message} ts=${new Date().toISOString()} ===\n`);
    out.end();
  });

  return { pid: child.pid, logPath, child };
}
