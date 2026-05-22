'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { TAB_IDS, TAB_LABELS, type TabId } from './ClassSettingsModal/_lib';
import { GeneralTab } from './ClassSettingsModal/tabs/GeneralTab';
import { ColorTab } from './ClassSettingsModal/tabs/ColorTab';
import { MembersTab } from './ClassSettingsModal/tabs/MembersTab';
import { AnnouncementChannelsTab } from './ClassSettingsModal/tabs/AnnouncementChannelsTab';
import { GroupsTab } from './ClassSettingsModal/tabs/GroupsTab';
import { DailyPopupTab } from './ClassSettingsModal/tabs/DailyPopupTab';
import { AutoMessagesTab } from './ClassSettingsModal/tabs/AutoMessagesTab';
import { CameraDetectionTab } from './ClassSettingsModal/tabs/CameraDetectionTab';
import { ClassActivityTab } from './ClassSettingsModal/tabs/ClassActivityTab';
import { ClassActivityReportTab } from './ClassSettingsModal/tabs/ClassActivityReportTab';
import { LoungeTab } from './ClassSettingsModal/tabs/LoungeTab';

interface ClassSettingsModalProps {
  classId: string;
  initialTab?: TabId;
  onClose: () => void;
}

export function ClassSettingsModal({ classId, initialTab = 'general', onClose }: ClassSettingsModalProps) {
  const [tab, setTab] = useState<TabId>(initialTab);

  useEscClose(onClose);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        ref={focusTrapRef}
        className="flex h-[640px] max-h-[90vh] w-[860px] max-w-[95vw] flex-col overflow-hidden rounded-xl bg-[#313338] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="클래스 설정"
      >
        <header className="flex items-center justify-between border-b border-[#202225] px-5 py-4">
          <h2 className="text-lg font-semibold text-white">클래스 설정</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white"
            aria-label="닫기"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex flex-1 overflow-hidden">
          <nav className="flex w-44 flex-col gap-0.5 border-r border-[#202225] bg-[#2c2e35] p-2">
            {TAB_IDS.map((id) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                  tab === id
                    ? 'bg-orange-600/15 text-orange-200'
                    : 'text-zinc-400 hover:bg-zinc-700/50 hover:text-zinc-200'
                }`}
              >
                {TAB_LABELS[id]}
              </button>
            ))}
          </nav>

          <main className="flex-1 overflow-y-auto px-5 py-4">
            {tab === 'general' && <GeneralTab classId={classId} />}
            {tab === 'members' && <MembersTab classId={classId} />}
            {tab === 'groups' && <GroupsTab classId={classId} />}
            {tab === 'announcements' && <AnnouncementChannelsTab classId={classId} />}
            {tab === 'daily-popup' && <DailyPopupTab classId={classId} />}
            {tab === 'auto-messages' && <AutoMessagesTab classId={classId} />}
            {tab === 'camera-detection' && <CameraDetectionTab classId={classId} />}
            {tab === 'activity' && <ClassActivityTab classId={classId} />}
            {tab === 'report' && <ClassActivityReportTab classId={classId} />}
            {tab === 'color' && <ColorTab classId={classId} />}
            {tab === 'lounge' && <LoungeTab classId={classId} />}
          </main>
        </div>
      </div>
    </div>
  );
}
