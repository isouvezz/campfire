#!/usr/bin/env node
/**
 * STT 용량 측정 부하 생성기.
 * 사용: node load.mjs --url wss://host/daglo-1 --streams 3 --sample sample.raw --seconds 120
 * 출력: stdout CSV (ts_ms,stream,event,latency_ms)
 *
 * STT 오디오 계약: 48kHz raw PCM, 0.5초 청크. (48000 * 2bytes * 0.5s = 48000 bytes/청크)
 */
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => {
    if (cur.startsWith('--')) acc.push([cur.slice(2), arr[i + 1]]);
    return acc;
  }, []),
);
const url = args.url;
const streams = Number(args.streams ?? 1);
const seconds = Number(args.seconds ?? 60);
const CHUNK_BYTES = 48000; // 48kHz * 2byte * 0.5s
const audio = readFileSync(args.sample);

function log(stream, event, latency) {
  process.stdout.write(`${Date.now()},${stream},${event},${latency ?? ''}\n`);
}

function runStream(i) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    let offset = 0;
    let lastSentAt = 0;
    let timer;
    ws.on('open', () => {
      log(i, 'open');
      timer = setInterval(() => {
        if (offset + CHUNK_BYTES > audio.length) offset = 0; // 루프
        lastSentAt = Date.now();
        ws.send(audio.subarray(offset, offset + CHUNK_BYTES));
        offset += CHUNK_BYTES;
      }, 500);
    });
    ws.on('message', () => log(i, 'recv', Date.now() - lastSentAt));
    ws.on('error', (e) => log(i, `error:${e.message}`));
    ws.on('close', () => { clearInterval(timer); log(i, 'close'); resolve(); });
    setTimeout(() => ws.close(), seconds * 1000);
  });
}

log('-', 'config', `streams=${streams},seconds=${seconds}`);
await Promise.all(Array.from({ length: streams }, (_, i) => runStream(i + 1)));
log('-', 'done');
