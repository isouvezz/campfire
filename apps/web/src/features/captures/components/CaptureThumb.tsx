'use client';
import { Check, X } from 'lucide-react';
import type { JobEntry } from '../lib/group-captures';
import { confidenceToPercent, isFaceDetected } from '../../camera/lib/face-detect-lib';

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

export function CaptureThumb({ index, entry, onOpen, compact }: { index: number; entry: JobEntry; onOpen?: (entry: JobEntry) => void; compact?: boolean }) {
  const captured = entry.status === 'captured';
  // 미인식(캡쳐됐으나 얼굴 미감지) — 가시성 위해 빨간 테두리.
  const unrecognized = captured && !isFaceDetected(entry.faceConfidence);
  // 작게(compact) + 캡쳐 이미지일 때는 오버레이가 작은 타일을 다 가리므로 hover 시에만 노출.
  const overlayHover = compact && captured ? 'opacity-0 transition-opacity group-hover:opacity-100' : '';
  return (
    <div className={`group relative aspect-[16/10] overflow-hidden rounded-md bg-hover ${unrecognized ? 'ring-2 ring-red-500' : ''}`}>
      {captured && entry.captureId ? (
        <img
          src={`/api/v1/camera-captures/${entry.captureId}/image`}
          alt={entry.name}
          className="h-full w-full cursor-pointer object-cover"
          onClick={() => onOpen?.(entry)}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center px-1 text-center text-[11px] leading-tight text-muted-foreground">
          {entry.status === 'skipped' ? REASON_LABEL[entry.reason ?? ''] : '무응답'}
        </div>
      )}
      {captured && entry.captureId && entry.faceBox && (
        <div
          className="pointer-events-none absolute border-2 border-emerald-400/80"
          style={{
            left: `${entry.faceBox.x * 100}%`,
            top: `${entry.faceBox.y * 100}%`,
            width: `${entry.faceBox.w * 100}%`,
            height: `${entry.faceBox.h * 100}%`,
          }}
        />
      )}
      <div className={`absolute inset-x-0 top-0 flex items-center justify-between gap-1 bg-black/55 px-1.5 py-0.5 text-[11px] text-white ${overlayHover}`}>
        <span className="truncate">{index > 0 ? `${index} ` : ''}{entry.name}</span>
        {captured ? (
          isFaceDetected(entry.faceConfidence) ? (
            <span className="flex shrink-0 items-center gap-0.5 font-semibold">
              <span className="tabular-nums text-emerald-400">{confidenceToPercent(entry.faceConfidence as number)}%</span>
              <Check size={13} strokeWidth={3} className="text-emerald-400" />
            </span>
          ) : (
            <span className="flex shrink-0 items-center gap-0.5 font-semibold">
              <span className="text-red-300">미인식</span>
              <X size={13} strokeWidth={3} className="text-red-400" />
            </span>
          )
        ) : (
          <span className="shrink-0">{entry.status === 'skipped' ? '✗' : '–'}</span>
        )}
      </div>
      <div className={`absolute inset-x-0 bottom-0 bg-black/55 px-1.5 py-0.5 text-[10px] text-zinc-200 ${overlayHover}`}>
        {captured ? fmtTime(entry.capturedAt) : entry.status === 'skipped' ? '스킵' : ''}
      </div>
    </div>
  );
}
