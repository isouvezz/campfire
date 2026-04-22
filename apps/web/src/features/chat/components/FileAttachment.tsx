'use client';

import { useState } from 'react';
import { FileText, Download } from 'lucide-react';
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

export function FileAttachment({ attachment }: FileAttachmentProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const isImage = attachment.mimeType.startsWith('image/');

  if (isImage) {
    return (
      <>
        <div className="mt-1 max-w-[400px]">
          <button onClick={() => setLightboxOpen(true)} className="block">
            <img
              src={attachment.url}
              alt={attachment.fileName}
              loading="lazy"
              className="cursor-zoom-in rounded border border-zinc-700 object-contain transition-opacity hover:opacity-90"
              style={{ maxHeight: 300 }}
            />
          </button>
          <div className="mt-0.5 text-[10px] text-zinc-600">
            {attachment.fileName} ({formatFileSize(attachment.fileSize)})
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
    <div className="mt-1 flex items-center gap-2 rounded border border-zinc-700 bg-zinc-800/50 px-3 py-2">
      <FileText size={20} className="text-zinc-400" />
      <div className="flex-1 min-w-0">
        <div className="truncate text-sm text-zinc-300">{attachment.fileName}</div>
        <div className="text-[10px] text-zinc-600">{formatFileSize(attachment.fileSize)}</div>
      </div>
      <a
        href={attachment.url}
        download={attachment.fileName}
        className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white"
      >
        <Download size={16} />
      </a>
    </div>
  );
}
