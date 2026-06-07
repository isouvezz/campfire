'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { TAB_IDS, TAB_LABELS, canEditClassSettings, type TabId } from './ClassSettingsModal/_lib';
import { GeneralTab } from './ClassSettingsModal/tabs/GeneralTab';
import { MembersTab } from './ClassSettingsModal/tabs/MembersTab';
import { GroupsTab } from './ClassSettingsModal/tabs/GroupsTab';
import { DailyPopupTab } from './ClassSettingsModal/tabs/DailyPopupTab';
import { AutoMessagesTab } from './ClassSettingsModal/tabs/AutoMessagesTab';
import { ClassActivityTab } from './ClassSettingsModal/tabs/ClassActivityTab';
import { ClassActivityReportTab } from './ClassSettingsModal/tabs/ClassActivityReportTab';
import { ReportsTab } from './ClassSettingsModal/tabs/ReportsTab';
import { ChannelsTab } from './ClassSettingsModal/tabs/ChannelsTab';
// [LOUNGE-DISABLED 2026-05-26] 라운지 기능 보류 — import { LoungeTab } from './ClassSettingsModal/tabs/LoungeTab';

interface ClassSettingsModalProps {
  classId: string;
  initialTab?: TabId;
  viewerRole?: string;
  isAdmin?: boolean;
  onClose: () => void;
}

export function ClassSettingsModal({ classId, initialTab = 'general', viewerRole, isAdmin = false, onClose }: ClassSettingsModalProps) {
  const [tab, setTab] = useState<TabId>(initialTab);

  // 신고함·채널 탭은 매니저/ADMIN만 노출.
  const canModerate = canEditClassSettings(viewerRole, isAdmin);
  const visibleTabIds = TAB_IDS.filter((id) => (id !== 'reports' && id !== 'channels') || canModerate);

  useEscClose(onClose);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();

  // 방어선 — 클래스 설정 모달은 관리자 전용. 진입점(ProfileFooter 버튼·딥링크)이 이미 게이팅하지만
  // 권한 없는 사용자에게는 어떤 경로로도 렌더되지 않도록 모달 자체에서도 차단(이중 방어).
  if (!canModerate) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        ref={focusTrapRef}
        className="flex h-[640px] max-h-[90vh] w-[860px] max-w-[95vw] flex-col overflow-hidden rounded-xl bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="설정"
      >
        <header className="flex items-center justify-between border-b border-border-strong px-5 py-4">
          <h2 className="text-lg font-semibold text-foreground-strong">설정</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong"
            aria-label="닫기"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex flex-1 overflow-hidden">
          <nav className="flex w-44 flex-col gap-0.5 border-r border-border-strong bg-surface-panel p-2">
            {visibleTabIds.map((id) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                  tab === id
                    ? 'bg-orange-600/15 text-orange-700 dark:text-orange-200'
                    : 'text-muted-foreground hover:bg-control/50 hover:text-foreground-bright'
                }`}
              >
                {TAB_LABELS[id]}
              </button>
            ))}
          </nav>

          <main className="flex-1 overflow-y-auto px-5 py-4">
            {tab === 'general' && <GeneralTab classId={classId} />}
            {tab === 'members' && <MembersTab classId={classId} viewerRole={viewerRole} />}
            {tab === 'groups' && <GroupsTab classId={classId} />}
            {tab === 'daily-popup' && <DailyPopupTab classId={classId} />}
            {tab === 'auto-messages' && <AutoMessagesTab classId={classId} />}
            {tab === 'activity' && <ClassActivityTab classId={classId} />}
            {tab === 'report' && <ClassActivityReportTab classId={classId} />}
            {tab === 'reports' && canModerate && <ReportsTab classId={classId} />}
            {tab === 'channels' && canModerate && <ChannelsTab classId={classId} />}
            {/* [LOUNGE-DISABLED 2026-05-26] 라운지 기능 보류 — {tab === 'lounge' && <LoungeTab classId={classId} />} */}
          </main>
        </div>
      </div>
    </div>
  );
}
