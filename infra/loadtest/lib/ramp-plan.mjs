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

function camel(s) {
  return s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

/**
 * `--kebab-key value`(숫자/문자) 및 `--flag` / `--no-flag`(boolean) 파서.
 * defaults에 없는 키는 무시한다. 기본값 타입(number/boolean)에 맞춰 캐스팅.
 * @param {string[]} argv process.argv.slice(2)
 * @param {Record<string, number|boolean|string>} defaults
 */
export function parseArgs(argv, defaults) {
  const out = { ...defaults };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--')) continue;
    const raw = tok.slice(2);
    if (raw.startsWith('no-')) {
      const ck = camel(raw.slice(3));
      if (typeof defaults[ck] === 'boolean') { out[ck] = false; continue; }
    }
    const ck = camel(raw);
    if (!(ck in defaults)) {
      // unknown 플래그: 다음 토큰이 값(--로 시작 안 함)이면 그 값만 소비, 아니면 그대로 둠
      if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) i++;
      continue;
    }
    if (typeof defaults[ck] === 'boolean') {
      out[ck] = true;
    } else {
      const val = argv[++i];
      out[ck] = typeof defaults[ck] === 'number' ? Number(val) : val;
    }
  }
  return out;
}

/**
 * `--bots` 문자열을 봇 배열로 파싱 (DB 없이 직접 지정용).
 * 형식: "id=host[:port],id=host[:port],..." (기본 포트 8080).
 * host를 그대로 publicIp로 매핑 — 호출 시 --use-private-ip 없이 이 host로 직접 접속.
 * @param {string} str
 * @param {number} defaultPort
 * @returns {Array<{id:string, publicIp:string, privateIp:null, agentPort:number}>}
 */
export function parseBots(str, defaultPort = 8080) {
  return str
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const eq = entry.indexOf('=');
      if (eq === -1) throw new Error(`잘못된 --bots 항목: "${entry}" (형식: id=host[:port])`);
      const id = entry.slice(0, eq).trim();
      const hostPort = entry.slice(eq + 1).trim();
      const colon = hostPort.lastIndexOf(':');
      const host = colon === -1 ? hostPort : hostPort.slice(0, colon);
      const port = colon === -1 ? defaultPort : Number(hostPort.slice(colon + 1));
      if (!id || !host || !Number.isInteger(port)) {
        throw new Error(`잘못된 --bots 항목: "${entry}" (형식: id=host[:port])`);
      }
      return { id, publicIp: host, privateIp: null, agentPort: port };
    });
}
