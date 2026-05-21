export class JobsRegistry {
  constructor({ capacityMax }) {
    this.capacityMax = capacityMax;
    this.jobs = new Map(); // id → {id, publisherCount, roomName, startedAt, pid}
  }

  remainingCapacity() {
    let used = 0;
    for (const j of this.jobs.values()) used += j.publisherCount;
    return this.capacityMax - used;
  }

  canFit(publisherCount) {
    return this.remainingCapacity() >= publisherCount;
  }

  add(job) {
    const existing = this.jobs.get(job.id);
    if (existing) {
      if (existing.publisherCount !== job.publisherCount || existing.roomName !== job.roomName) {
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
