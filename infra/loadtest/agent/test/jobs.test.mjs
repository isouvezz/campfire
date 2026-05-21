import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JobsRegistry } from '../lib/jobs.mjs';

test('빈 레지스트리 remainingCapacity = cap', () => {
  const r = new JobsRegistry({ capacityMax: 350 });
  assert.equal(r.remainingCapacity(), 350);
  assert.deepEqual(r.list(), []);
});

test('add → remaining 감소', () => {
  const r = new JobsRegistry({ capacityMax: 350 });
  r.add({ id: 'j1', publisherCount: 100, roomName: 'class-loadtest-1', startedAt: new Date(), pid: 111 });
  assert.equal(r.remainingCapacity(), 250);
  assert.equal(r.list().length, 1);
});

test('canFit 검증', () => {
  const r = new JobsRegistry({ capacityMax: 350 });
  r.add({ id: 'j1', publisherCount: 200, roomName: 'class-x', startedAt: new Date(), pid: 111 });
  assert.equal(r.canFit(150), true);
  assert.equal(r.canFit(151), false);
});

test('remove로 capacity 회수', () => {
  const r = new JobsRegistry({ capacityMax: 350 });
  r.add({ id: 'j1', publisherCount: 100, roomName: 'r', startedAt: new Date(), pid: 1 });
  r.remove('j1');
  assert.equal(r.remainingCapacity(), 350);
  assert.deepEqual(r.list(), []);
});

test('중복 add → 동일 id면 기존 반환, 다르면 throw', () => {
  const r = new JobsRegistry({ capacityMax: 350 });
  const job = { id: 'j1', publisherCount: 50, roomName: 'r', startedAt: new Date(), pid: 1 };
  r.add(job);
  assert.equal(r.add(job), false); // 멱등: 이미 있음 = false 반환 (재실행 안 함)
  assert.throws(() => r.add({ ...job, publisherCount: 99 }), /conflict/i);
});

test('snapshot에 elapsedSec 포함', () => {
  const r = new JobsRegistry({ capacityMax: 350 });
  const startedAt = new Date(Date.now() - 5000);
  r.add({ id: 'j1', publisherCount: 10, roomName: 'r', startedAt, pid: 1 });
  const snap = r.list()[0];
  assert.ok(snap.elapsedSec >= 4 && snap.elapsedSec <= 6);
});
