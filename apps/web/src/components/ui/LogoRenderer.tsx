'use client';

import { useState } from 'react';
import type { BrandingResolution } from '@/lib/branding';

interface LogoRendererProps {
  branding: BrandingResolution;
  className?: string;
}

export function LogoRenderer({ branding, className }: LogoRendererProps) {
  const [imageFailed, setImageFailed] = useState(false);

  if (branding.mode === 'image' && branding.image && !imageFailed) {
    return (
      <img
        src={branding.image}
        alt={branding.text}
        className={`h-6 w-auto max-w-[140px] object-contain ${className ?? ''}`}
        onError={() => setImageFailed(true)}
      />
    );
  }
  return <h1 className={`text-sm font-bold text-foreground-strong ${className ?? ''}`}>{branding.text}</h1>;
}
