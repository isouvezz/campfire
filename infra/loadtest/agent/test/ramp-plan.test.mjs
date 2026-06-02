import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channelLoad, planStep, pickBot, lostJobs, parseArgs, parseBots } from '../../lib/ramp-plan.mjs';

test('channelLoad: 5명 방 = pub5 + sub4 = 9', () => {
  assert.equal(channelLoad(5), 9);
});
test('channelLoad: 1명 방 = pub1 + sub0 = 1', () => {
  assert.equal(channelLoad(1), 1);
});

const CFG = { coarseStep: 25, fineStep: 5, coarseUntil: 200, peoplePerChannel: 5, maxPeople: 400 };

test('planStep: 거친 구간(<200)은 +25명/5방', () => {
  assert.deepEqual(planStep(0, CFG), { stepPeople: 25, channelsToAdd: 5 });
  assert.deepEqual(planStep(175, CFG), { stepPeople: 25, channelsToAdd: 5 });
});
test('planStep: 정밀 구간(>=200)은 +5명/1방', () => {
  assert.deepEqual(planStep(200, CFG), { stepPeople: 5, channelsToAdd: 1 });
  assert.deepEqual(planStep(305, CFG), { stepPeople: 5, channelsToAdd: 1 });
});
test('planStep: maxPeople 도달 시 0', () => {
  assert.deepEqual(planStep(400, CFG), { stepPeople: 0, channelsToAdd: 0 });
});
test('planStep: 남은 인원이 채널당 인원 미만이면 0방', () => {
  assert.deepEqual(planStep(398, CFG), { stepPeople: 0, channelsToAdd: 0 });
});
test('planStep: 상한 직전 부분 스텝은 채널 단위로 절삭', () => {
  // 190에서 거친 스텝 25면 215지만 max 가정 200이면 10명(2방)으로 절삭
  const cfg = { ...CFG, maxPeople: 200 };
  assert.deepEqual(planStep(190, cfg), { stepPeople: 10, channelsToAdd: 2 });
});

test('pickBot: 잔여 가장 큰 online 봇 선택', () => {
  const bots = [
    { id: 'a', online: true, remainingCapacity: 90 },
    { id: 'b', online: true, remainingCapacity: 120 },
    { id: 'c', online: true, remainingCapacity: 50 },
  ];
  assert.equal(pickBot(bots, 9).id, 'b');
});
test('pickBot: offline 봇 제외', () => {
  const bots = [
    { id: 'a', online: false, remainingCapacity: 700 },
    { id: 'b', online: true, remainingCapacity: 30 },
  ];
  assert.equal(pickBot(bots, 9).id, 'b');
});
test('pickBot: 방 1개 부하(9) 못 받으면 null', () => {
  const bots = [
    { id: 'a', online: true, remainingCapacity: 8 },
    { id: 'b', online: true, remainingCapacity: 5 },
  ];
  assert.equal(pickBot(bots, 9), null);
});
test('pickBot: 빈 배열 → null', () => {
  assert.equal(pickBot([], 9), null);
});

test('lostJobs: 실제가 기대보다 적으면 유실분', () => {
  assert.equal(lostJobs(10, 7), 3);
});
test('lostJobs: 실제 >= 기대면 0', () => {
  assert.equal(lostJobs(10, 10), 0);
  assert.equal(lostJobs(10, 12), 0);
});

const DEFAULTS = {
  peoplePerChannel: 5, video: true, coarseStep: 25, fineStep: 5,
  coarseUntil: 200, maxPeople: 400, stepInterval: 30, durationSec: 2400,
  usePrivateIp: false, dryRun: false,
};

test('parseArgs: 기본값 유지', () => {
  assert.deepEqual(parseArgs([], DEFAULTS), DEFAULTS);
});
test('parseArgs: --key value 로 숫자 덮어쓰기 (kebab→camel)', () => {
  const r = parseArgs(['--max-people', '600', '--people-per-channel', '4'], DEFAULTS);
  assert.equal(r.maxPeople, 600);
  assert.equal(typeof r.maxPeople, 'number');
  assert.equal(r.peoplePerChannel, 4);
});
test('parseArgs: boolean 플래그는 존재만으로 true', () => {
  const r = parseArgs(['--dry-run'], DEFAULTS);
  assert.equal(r.dryRun, true);
});
test('parseArgs: --no-key 로 boolean false', () => {
  const r = parseArgs(['--no-video'], DEFAULTS);
  assert.equal(r.video, false);
});
test('parseArgs: 알 수 없는 플래그는 무시', () => {
  const r = parseArgs(['--bogus', 'x'], DEFAULTS);
  assert.deepEqual(r, DEFAULTS);
});
test('parseArgs: 알 수 없는 플래그가 뒤따르는 실제 플래그를 삼키지 않음', () => {
  const r = parseArgs(['--bogus', '--dry-run'], DEFAULTS);
  assert.equal(r.dryRun, true);
});
test('parseArgs: 알 수 없는 value 플래그는 자기 값만 소비', () => {
  const r = parseArgs(['--bogus', 'x', '--dry-run'], DEFAULTS);
  assert.equal(r.dryRun, true);
});

test('parseBots: id=host 목록 파싱 (기본 포트 8080)', () => {
  const bots = parseBots('loadtest-1=10.0.1.171,loadtest-2=10.0.1.214');
  assert.deepEqual(bots, [
    { id: 'loadtest-1', publicIp: '10.0.1.171', privateIp: null, agentPort: 8080 },
    { id: 'loadtest-2', publicIp: '10.0.1.214', privateIp: null, agentPort: 8080 },
  ]);
});
test('parseBots: host:port 명시 + 공백 허용', () => {
  const bots = parseBots(' loadtest-1=10.0.1.171:9090 , loadtest-2=10.0.1.214 ');
  assert.equal(bots[0].agentPort, 9090);
  assert.equal(bots[1].agentPort, 8080);
});
test('parseBots: 빈 문자열 → 빈 배열', () => {
  assert.deepEqual(parseBots(''), []);
});
test('parseBots: 잘못된 항목(= 없음)은 throw', () => {
  assert.throws(() => parseBots('loadtest-1'), /--bots/);
});
