/**
 * job 한 건의 봇 자원 사용량 = publisherCount + subscriberCount.
 * publisher 1명 = 1 sim participant publishing, subscriber 1명 = 1 sim participant only subscribing.
 * 둘 다 봇 CPU/메모리/네트워크에 비례 소비.
 */
function jobLoad(job) {
  const pub = job.publisherCount ?? 0;
  const sub = job.subscriberCount ?? 0;
  return pub + sub;
}

export class JobsRegistry {
  constructor({ capacityMax }) {
    this.capacityMax = capacityMax;
    this.jobs = new Map(); // id → {id, publisherCount, subscriberCount, roomName, startedAt, pid}
  }

  remainingCapacity() {
    let used = 0;
    for (const j of this.jobs.values()) used += jobLoad(j);
    return this.capacityMax - used;
  }

  canFit(load) {
    return this.remainingCapacity() >= load;
  }

  add(job) {
    const existing = this.jobs.get(job.id);
    if (existing) {
      const sameParams =
        existing.publisherCount === job.publisherCount &&
        (existing.subscriberCount ?? 0) === (job.subscriberCount ?? 0) &&
        existing.roomName === job.roomName;
      if (!sameParams) {
        throw new Error(`conflict: job ${job.id} already exists with different params`);
      }
      return false; // 멱등: 이미 등록됨
    }
    this.jobs.set(job.id, job);
    return true;
  }

  remove(id) {
    return this.jobs.delete(id);
  }

  get(id) {
    return this.jobs.get(id);
  }

  list() {
    const now = Date.now();
    return [...this.jobs.values()].map((j) => ({
      ...j,
      elapsedSec: Math.floor((now - new Date(j.startedAt).getTime()) / 1000),
    }));
  }
}
