'use client';
import type { JobEntry } from '../lib/group-captures';

const REASON_LABEL: Record<string, string> = {
  CAMERA_OFF: '📷 카메라 꺼짐',
  CAPTURE_FAILED: '⚠ 캡쳐 실패',
  UPLOAD_FAILED: '⚠ 업로드 실패',
};

function fmtTime(iso?: string): string {
  if (!iso) return '';
  const kst = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  return kst.toISOString().slice(0, 19).replace('T', ' ');
}

export function CaptureThumb({ index, entry, onOpen }: { index: number; entry: JobEntry; onOpen?: (captureId: string) => void }) {
  const captured = entry.status === 'captured';
  return (
    <div className="relative aspect-[16/10] overflow-hidden rounded-md bg-zinc-800">
      {captured && entry.captureId ? (
        <img
          src={`/api/v1/camera-captures/${entry.captureId}/image`}
          alt={entry.name}
          className="h-full w-full cursor-pointer object-cover"
          onClick={() => entry.captureId && onOpen?.(entry.captureId)}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-xs text-zinc-400">
          {entry.status === 'skipped' ? REASON_LABEL[entry.reason ?? ''] : '무응답'}
        </div>
      )}
      <div className="absolute inset-x-0 top-0 flex justify-between bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
        <span className="truncate">{index} {entry.name}</span>
        <span>{captured ? '✓' : entry.status === 'skipped' ? '✗' : '–'}</span>
      </div>
      <div className="absolute inset-x-0 bottom-0 bg-black/55 px-1.5 py-0.5 text-[9px] text-zinc-200">
        {captured ? fmtTime(entry.capturedAt) : entry.status === 'skipped' ? '스킵' : ''}
      </div>
    </div>
  );
}
