import type { FaceBox } from '@/features/camera/lib/face-detect-lib';

export interface CaptureRow { id: string; userId: string; jobId: string; capturedAt: string; faceConfidence?: number | null; faceBox?: FaceBox | null; }
export interface SkipRow { userId: string; jobId: string; reason: 'CAMERA_OFF' | 'CAPTURE_FAILED' | 'UPLOAD_FAILED'; capturedAt: string; }
export interface RosterMember { userId: string; name: string; }

export type EntryStatus = 'captured' | 'skipped' | 'noResponse';
export interface JobEntry { userId: string; name: string; status: EntryStatus; captureId?: string; reason?: SkipRow['reason']; capturedAt?: string; faceConfidence?: number | null; faceBox?: FaceBox | null; }
export interface JobGroup { jobId: string; summary: { captured: number; skipped: number; noResponse: number }; entries: JobEntry[]; }

export function groupByJob(captures: CaptureRow[], skips: SkipRow[], roster: RosterMember[]): JobGroup[] {
  const jobIds = [...new Set([...captures.map((c) => c.jobId), ...skips.map((s) => s.jobId)])].sort();
  const capByKey = new Map(captures.map((c) => [`${c.jobId}:${c.userId}`, c]));
  const skipByKey = new Map(skips.map((s) => [`${s.jobId}:${s.userId}`, s]));

  return jobIds.map((jobId) => {
    const entries: JobEntry[] = roster.map((m) => {
      const cap = capByKey.get(`${jobId}:${m.userId}`);
      if (cap) return { userId: m.userId, name: m.name, status: 'captured', captureId: cap.id, capturedAt: cap.capturedAt, faceConfidence: cap.faceConfidence ?? null, faceBox: cap.faceBox ?? null };
      const sk = skipByKey.get(`${jobId}:${m.userId}`);
      if (sk) return { userId: m.userId, name: m.name, status: 'skipped', reason: sk.reason, capturedAt: sk.capturedAt };
      return { userId: m.userId, name: m.name, status: 'noResponse' };
    });
    const summary = {
      captured: entries.filter((e) => e.status === 'captured').length,
      skipped: entries.filter((e) => e.status === 'skipped').length,
      noResponse: entries.filter((e) => e.status === 'noResponse').length,
    };
    return { jobId, summary, entries };
  });
}
