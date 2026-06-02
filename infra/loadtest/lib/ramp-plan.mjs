// 램프 드라이버 순수 로직 — I/O 없음, 단위 테스트 대상.

/** 방 1개의 봇 부하 = publisher + subscriber(= pub-1). ppc=5 → 9. */
export function channelLoad(peoplePerChannel) {
  const sub = Math.max(0, peoplePerChannel - 1);
  return peoplePerChannel + sub;
}

/**
 * 현재 누적 인원에서 다음 스텝 계획.
 * coarseUntil 미만은 coarseStep, 이상은 fineStep. maxPeople 상한에서 채널 단위로 절삭.
 * @param {number} totalPeople 현재까지 투입한 인원
 * @param {{coarseStep:number,fineStep:number,coarseUntil:number,peoplePerChannel:number,maxPeople:number}} config
 * @returns {{stepPeople:number, channelsToAdd:number}}
 */
export function planStep(totalPeople, config) {
  const { coarseStep, fineStep, coarseUntil, peoplePerChannel, maxPeople } = config;
  if (totalPeople >= maxPeople) return { stepPeople: 0, channelsToAdd: 0 };
  let stepPeople = totalPeople < coarseUntil ? coarseStep : fineStep;
  if (totalPeople + stepPeople > maxPeople) stepPeople = maxPeople - totalPeople;
  const channelsToAdd = Math.floor(stepPeople / peoplePerChannel);
  return { stepPeople: channelsToAdd * peoplePerChannel, channelsToAdd };
}

/**
 * 방 1개를 받을 수 있는 online 봇 중 잔여 capacity 최대를 선택. 없으면 null.
 * @param {Array<{id:string, online:boolean, remainingCapacity:number}>} bots
 * @param {number} loadPerChannel 방 1개의 부하(= channelLoad)
 */
export function pickBot(bots, loadPerChannel) {
  const eligible = bots.filter((b) => b.online && b.remainingCapacity >= loadPerChannel);
  if (eligible.length === 0) return null;
  return eligible.reduce((best, b) => (b.remainingCapacity > best.remainingCapacity ? b : best));
}

/** 기대 job 수보다 실제 적으면 유실분(봇 CPU 의심 신호). */
export function lostJobs(expectedCount, actualCount) {
  return Math.max(0, expectedCount - actualCount);
}
