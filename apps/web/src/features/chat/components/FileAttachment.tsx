'use client';

import { useState } from 'react';
import { FileText, Download, FileSpreadsheet, FileImage, FileArchive, Presentation } from 'lucide-react';
import type { AttachmentDto } from '@campfire/shared';
import { Lightbox } from '@/components/ui/Lightbox';

interface FileAttachmentProps {
  attachment: AttachmentDto;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileIcon(mimeType: string) {
  if (mimeType.startsWith('image/')) return <FileImage size={20} className="text-green-400" />;
  if (mimeType === 'application/pdf') return <FileText size={20} className="text-red-400" />;
  if (mimeType.includes('zip') || mimeType.includes('gzip') || mimeType.includes('compress')) return <FileArchive size={20} className="text-yellow-400" />;
  if (mimeType.includes('sheet') || mimeType === 'text/csv') return <FileSpreadsheet size={20} className="text-emerald-400" />;
  if (mimeType.includes('presentation')) return <Presentation size={20} className="text-orange-400" />;
  if (mimeType.includes('word') || mimeType.includes('document')) return <FileText size={20} className="text-blue-400" />;
  if (mimeType === 'application/json' || mimeType === 'text/plain') return <FileText size={20} className="text-zinc-400" />;
  return <FileText size={20} className="text-zinc-400" />;
}

function getFileColor(mimeType: string): string {
  if (mimeType === 'application/pdf') return 'border-red-900/30 bg-red-950/20';
  if (mimeType.includes('zip') || mimeType.includes('gzip')) return 'border-yellow-900/30 bg-yellow-950/20';
  if (mimeType.includes('sheet') || mimeType === 'text/csv') return 'border-emerald-900/30 bg-emerald-950/20';
  if (mimeType.includes('presentation')) return 'border-orange-900/30 bg-orange-950/20';
  if (mimeType.includes('word') || mimeType.includes('document')) return 'border-blue-900/30 bg-blue-950/20';
  return 'border-zinc-700 bg-zinc-800/50';
}

export function FileAttachment({ attachment }: FileAttachmentProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const isImage = attachment.mimeType.startsWith('image/');

  if (isImage) {
    return (
      <>
        <div className="mt-1.5 max-w-[280px] sm:max-w-[350px] md:max-w-[400px]">
          <button onClick={() => setLightboxOpen(true)} className="block overflow-hidden rounded-lg">
            <img
              src={attachment.url}
              alt={attachment.fileName}
              loading="lazy"
              className="cursor-zoom-in rounded-lg border border-zinc-700/50 object-contain transition-all hover:brightness-90"
              style={{ maxHeight: 300 }}
              onLoad={() => window.dispatchEvent(new CustomEvent('chat-attachment-loaded'))}
            />
          </button>
          <div className="mt-1 text-[10px] text-zinc-600">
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

  return (
    <div className={`mt-1.5 flex items-center gap-3 rounded-lg border px-3 py-2.5 ${getFileColor(attachment.mimeType)}`}>
      {getFileIcon(attachment.mimeType)}
      <div className="flex-1 min-w-0">
        <div className="truncate text-sm font-medium text-zinc-300">{attachment.fileName}</div>
        <div className="text-[10px] text-zinc-500">{formatFileSize(attachment.fileSize)}</div>
      </div>
      <a
        href={attachment.url}
        download={attachment.fileName}
        className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white"
        aria-label="다운로드"
      >
        <Download size={16} />
      </a>
    </div>
  );
}
