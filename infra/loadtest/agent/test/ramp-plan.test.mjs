import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channelLoad, planStep, pickBot, lostJobs } from '../../lib/ramp-plan.mjs';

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
