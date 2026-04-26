'use client';

import Link from 'next/link';
import { ChevronRight, Home } from 'lucide-react';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface BreadcrumbProps {
  items: BreadcrumbItem[];
}

export function Breadcrumb({ items }: BreadcrumbProps) {
  return (
    <nav className="mb-4 flex items-center gap-1.5 text-sm" aria-label="Breadcrumb">
      <Link
        href="/"
        className="flex items-center gap-1 text-zinc-500 transition-colors hover:text-zinc-300"
      >
        <Home size={14} />
      </Link>
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <span key={idx} className="flex items-center gap-1.5">
            <ChevronRight size={12} className="text-zinc-600" />
            {isLast || !item.href ? (
              <span className="text-zinc-300 font-medium">{item.label}</span>
            ) : (
              <Link
                href={item.href}
                className="text-zinc-500 transition-colors hover:text-zinc-300"
              >
                {item.label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}
