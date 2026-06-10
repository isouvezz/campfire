'use client';

import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CaptureMonitor } from '@/features/captures/components/CaptureMonitor';
import { RecordingsView } from './RecordingsView';
import { MonitorClipList } from '@/features/monitor/components/MonitorClipList';

type Tab = 'captures' | 'recordings' | 'clips';

interface ClassMonitoringViewProps {
  classId: string;
}

export function ClassMonitoringView({ classId }: ClassMonitoringViewProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const initial: Tab =
    searchParams.get('tab') === 'recordings' ? 'recordings'
    : searchParams.get('tab') === 'clips' ? 'clips'
    : 'captures';
  const [tab, setTab] = useState<Tab>(initial);

  function selectTab(next: Tab) {
    setTab(next);
    const qs = next === 'captures' ? '' : `?tab=${next}`;
    router.replace(`${pathname}${qs}`);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-border-strong bg-surface-raised px-3">
        {([['captures', '캡쳐 모니터링'], ['recordings', '녹화'], ['clips', '모니터 클립']] as const).map(([id, label]) => (
          <button
            key={id}
            onClick={() => selectTab(id)}
            className={`-mb-px border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
              tab === id ? 'border-orange-500 text-foreground-strong' : 'border-transparent text-muted-foreground hover:text-foreground-bright'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {tab === 'captures' ? (
          <CaptureMonitor
            baseUrl={`/api/v1/classes/${classId}/captures`}
            downloadUrl={`/api/v1/classes/${classId}/captures/download`}
          />
        ) : tab === 'recordings' ? (
          <RecordingsView classId={classId} />
        ) : (
          <MonitorClipList classId={classId} />
        )}
      </div>
    </div>
  );
}
