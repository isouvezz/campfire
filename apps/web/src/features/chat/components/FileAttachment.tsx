'use client';

import { useState } from 'react';
import type { CSSProperties } from 'react';
import { FileText, Download, FileSpreadsheet, FileImage, FileArchive, Presentation } from 'lucide-react';
import type { AttachmentDto } from '@campfire/shared';
import { Lightbox } from '@/components/ui/Lightbox';
import { TextPreviewModal } from './TextPreviewModal';

interface FileAttachmentProps {
  attachment: AttachmentDto;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 파일 아이콘 — Campfire 톤(zinc base)에서 type만 살짝 액센트로 구분 */
function getFileIcon(mimeType: string, size = 18) {
  if (mimeType === 'application/pdf') return <FileText size={size} className="text-red-600 dark:text-red-300/80" />;
  if (mimeType.includes('zip') || mimeType.includes('gzip') || mimeType.includes('compress')) return <FileArchive size={size} className="text-amber-600 dark:text-amber-300/80" />;
  if (mimeType.includes('sheet') || mimeType === 'text/csv') return <FileSpreadsheet size={size} className="text-emerald-600 dark:text-emerald-300/80" />;
  if (mimeType.includes('presentation')) return <Presentation size={size} className="text-orange-600 dark:text-orange-300/80" />;
  if (mimeType.includes('word') || mimeType.includes('document')) return <FileText size={size} className="text-blue-600 dark:text-blue-300/80" />;
  if (mimeType.startsWith('image/')) return <FileImage size={size} className="text-hover-foreground" />;
  return <FileText size={size} className="text-hover-foreground" />;
}

export function FileAttachment({ attachment }: FileAttachmentProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [textPreviewOpen, setTextPreviewOpen] = useState(false);
  // CLS 방지: 로드 전엔 4:3 placeholder, 로드 후 실측 비율로 갱신
  const [aspectRatio, setAspectRatio] = useState<string>('4 / 3');
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const isImage = attachment.mimeType.startsWith('image/');

  if (isImage && !imgError) {
    const containerStyle: CSSProperties = { aspectRatio, maxHeight: 300 };
    return (
      <>
        <div className="mt-1.5 max-w-[280px] sm:max-w-[350px] md:max-w-[400px]">
          <button onClick={() => setLightboxOpen(true)} className="block w-full">
            <div
              className="relative overflow-hidden rounded-lg border border-control/60 bg-hover/40"
              style={containerStyle}
            >
              <img
                src={attachment.url}
                alt={attachment.fileName}
                loading="lazy"
                className={`absolute inset-0 h-full w-full cursor-zoom-in object-contain transition-opacity hover:brightness-90 ${imgLoaded ? 'opacity-100' : 'opacity-0'}`}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth && img.naturalHeight) {
                    setAspectRatio(`${img.naturalWidth} / ${img.naturalHeight}`);
                  }
                  setImgLoaded(true);
                  window.dispatchEvent(new CustomEvent('chat-attachment-loaded'));
                }}
                onError={() => setImgError(true)}
              />
            </div>
          </button>
          <div className="mt-1 text-[10px] text-subtle-foreground">
            {attachment.fileName} · {formatFileSize(attachment.fileSize)}
          </div>
        </div>
        {lightboxOpen && (
          <Lightbox
            src={attachment.url}
            alt={attachment.fileName}
            onClose={() => setLightboxOpen(false)}
          />
        )}
      </>
    );
  }

  // 파일 카드 — 캠프파이어 톤(zinc + orange) 통일.
  // 카드 전체 클릭 가능 (download 또는 preview). 우측 다운로드 아이콘은 호버 시 강조.
  const isText = attachment.mimeType === 'text/plain';
  const cardClass =
    'group/att mt-1.5 flex max-w-md items-center gap-2.5 rounded-lg border border-border bg-surface-raised px-3 py-2 shadow-sm transition-colors hover:border-control-strong hover:bg-surface-hover dark:border-control/60 dark:bg-surface-panel dark:shadow-none';
  const cardInner = (
    <>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-control/40">
        {getFileIcon(attachment.mimeType)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-foreground-bright group-hover/att:text-foreground-strong">
          {attachment.fileName}
        </div>
        <div className="text-[11px] text-subtle-foreground">{formatFileSize(attachment.fileSize)}</div>
      </div>
      <Download size={14} className="shrink-0 text-subtle-foreground transition-colors group-hover/att:text-foreground-bright" />
    </>
  );

  if (isText) {
    return (
      <>
        <button
          type="button"
          onClick={() => setTextPreviewOpen(true)}
          // 버튼은 일부 UA에서 text-center가 기본이라 카드 정렬 위해 text-left 추가 (앵커는 불필요)
          className={`${cardClass} text-left`}
          aria-label={`${attachment.fileName} 미리보기`}
        >
          {cardInner}
        </button>
        {textPreviewOpen && (
          <TextPreviewModal
            fileName={attachment.fileName}
            url={attachment.url}
            onClose={() => setTextPreviewOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <a
      href={attachment.url}
      download={attachment.fileName}
      target="_blank"
      rel="noopener noreferrer"
      className={cardClass}
      aria-label={`${attachment.fileName} 다운로드`}
    >
      {cardInner}
    </a>
  );
}
