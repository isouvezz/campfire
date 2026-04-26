'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { useToast } from '@/components/Toast';
import { Breadcrumb } from '@/components/Breadcrumb';
import { Save, RefreshCw, Minus, Plus } from 'lucide-react';

interface SettingDef {
  key: string;
  label: string;
  description: string;
  type: 'text' | 'number' | 'boolean';
}

interface SettingSection {
  id: string;
  icon: string;
  title: string;
  settings: SettingDef[];
}

const SECTIONS: SettingSection[] = [
  {
    id: 'file',
    icon: '📁',
    title: '파일 설정',
    settings: [
      { key: 'site.maxUploadSize', label: '최대 업로드 크기 (MB)', description: '파일 업로드 시 허용되는 최대 용량을 MB 단위로 설정합니다.', type: 'number' },
      { key: 'site.allowedFileTypes', label: '허용 파일 타입', description: '업로드 가능한 파일 확장자 목록 (ex: jpg,png,pdf,mp4)', type: 'text' },
    ],
  },
  {
    id: 'class',
    icon: '👥',
    title: '클래스 설정',
    settings: [
      { key: 'livekit.maxParticipants', label: '최대 화상 참가자', description: '화상 채널에 동시 참여 가능한 최대 인원입니다.', type: 'number' },
      { key: 'site.maxMessageLength', label: '최대 메시지 길이', description: '채팅 메시지 한 건의 최대 문자 수입니다.', type: 'number' },
    ],
  },
  {
    id: 'recording',
    icon: '🎥',
    title: '녹화 설정',
    settings: [
      { key: 'recording.enabled', label: '녹화 기능', description: '화상 채널 녹화 기능을 활성화합니다.', type: 'boolean' },
      { key: 'recording.autoDelete', label: '녹화 자동 삭제 (일)', description: '녹화 파일을 자동으로 삭제하는 기간 (일 단위). 0이면 자동 삭제하지 않습니다.', type: 'number' },
    ],
  },
  {
    id: 'system',
    icon: '⚙️',
    title: '시스템',
    settings: [
      { key: 'site.name', label: '사이트 이름', description: '플랫폼에 표시되는 이름입니다.', type: 'text' },
      { key: 'auth.sessionTimeout', label: '세션 타임아웃 (분)', description: '비활동 시 자동 로그아웃되는 시간 (분 단위)입니다.', type: 'number' },
      { key: 'auth.maxLoginAttempts', label: '최대 로그인 시도', description: '계정 잠금 전 허용되는 로그인 시도 횟수입니다.', type: 'number' },
      { key: 'notification.emailEnabled', label: '이메일 알림', description: '이메일 알림 발송 기능을 활성화합니다.', type: 'boolean' },
      { key: 'maintenance.mode', label: '유지보수 모드', description: '활성화 시 관리자 외 접근이 차단됩니다.', type: 'boolean' },
    ],
  },
];

function ToggleSwitch({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
        value ? 'bg-orange-600' : 'bg-zinc-700'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
          value ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

function NumberStepper({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const numVal = parseInt(value, 10) || 0;
  return (
    <div className="flex items-center gap-0">
      <button
        type="button"
        onClick={() => onChange(String(Math.max(0, numVal - 1)))}
        className="flex h-10 w-9 items-center justify-center rounded-l-lg border border-r-0 border-zinc-700 bg-zinc-800 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white"
      >
        <Minus size={14} />
      </button>
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-24 border border-zinc-700 bg-zinc-900 px-3 text-center text-sm text-white placeholder-zinc-600 focus:border-zinc-500 focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <button
        type="button"
        onClick={() => onChange(String(numVal + 1))}
        className="flex h-10 w-9 items-center justify-center rounded-r-lg border border-l-0 border-zinc-700 bg-zinc-800 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white"
      >
        <Plus size={14} />
      </button>
    </div>
  );
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [savingSection, setSavingSection] = useState<string | null>(null);
  const { toast } = useToast();

  const loadSettings = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/admin/api/v1/admin/settings');
      if (res.ok) {
        const json = await res.json();
        const data = json.data ?? {};
        const map: Record<string, string> = {};
        if (Array.isArray(data)) {
          data.forEach((s: { key: string; value: unknown }) => {
            map[s.key] = typeof s.value === 'string' ? s.value : JSON.stringify(s.value);
          });
        } else {
          Object.entries(data).forEach(([k, v]) => {
            map[k] = typeof v === 'string' ? v : JSON.stringify(v);
          });
        }
        setSettings(map);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, []);

  useEffect(() => { loadSettings(); }, [loadSettings]);

  const handleSaveSection = async (section: SettingSection) => {
    setSavingSection(section.id);
    try {
      const body: Record<string, unknown> = {};
      for (const d of section.settings) {
        body[d.key] = settings[d.key] ?? '';
      }
      const res = await fetch('/admin/api/v1/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        toast(`${section.title} 저장되었습니다`, 'success');
      } else {
        toast('저장에 실패했습니다', 'error');
      }
    } catch {
      toast('저장에 실패했습니다', 'error');
    }
    setSavingSection(null);
  };

  const updateSetting = (key: string, value: string) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const isBoolTrue = (key: string): boolean => {
    const v = settings[key]?.toLowerCase();
    return v === 'true' || v === '1' || v === 'yes';
  };

  const renderInput = (def: SettingDef) => {
    switch (def.type) {
      case 'boolean':
        return (
          <div className="flex items-center gap-3">
            <ToggleSwitch
              value={isBoolTrue(def.key)}
              onChange={(v) => updateSetting(def.key, v ? 'true' : 'false')}
            />
            <span className="text-xs text-zinc-500">
              {isBoolTrue(def.key) ? '활성' : '비활성'}
            </span>
          </div>
        );
      case 'number':
        return (
          <NumberStepper
            value={settings[def.key] ?? '0'}
            onChange={(v) => updateSetting(def.key, v)}
          />
        );
      default:
        return (
          <input
            type="text"
            value={settings[def.key] ?? ''}
            onChange={(e) => updateSetting(def.key, e.target.value)}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-zinc-500 focus:outline-none"
            placeholder={def.label}
          />
        );
    }
  };

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="settings" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '시스템 설정' }]} />
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">시스템 설정</h1>
            <p className="mt-1 text-sm text-zinc-500">플랫폼 전역 설정 관리</p>
          </div>
          <button onClick={loadSettings} className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-2 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-white">
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            새로고침
          </button>
        </div>

        {isLoading ? (
          <div className="space-y-6">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="animate-pulse rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
                <div className="h-5 w-40 rounded bg-zinc-700" />
                <div className="mt-4 space-y-4">
                  <div className="h-10 w-full rounded bg-zinc-700/50" />
                  <div className="h-10 w-full rounded bg-zinc-700/50" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-6">
            {SECTIONS.map((section) => (
              <div key={section.id} className="rounded-xl border border-zinc-800 bg-[#2c2e35]">
                {/* Section header */}
                <div className="border-b border-zinc-800 px-6 py-4">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                    <span>{section.icon}</span>
                    {section.title}
                  </h2>
                </div>

                {/* Settings */}
                <div className="divide-y divide-zinc-800/60 px-6">
                  {section.settings.map((def) => (
                    <div key={def.key} className="flex items-start justify-between gap-8 py-5">
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <label className="text-sm font-medium text-white">{def.label}</label>
                          <span className="rounded bg-zinc-700/60 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">{def.key}</span>
                        </div>
                        <p className="mt-1 text-xs text-zinc-500">{def.description}</p>
                      </div>
                      <div className="shrink-0 pt-1">
                        {renderInput(def)}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Section save button */}
                <div className="border-t border-zinc-800 px-6 py-3 flex justify-end">
                  <button
                    onClick={() => handleSaveSection(section)}
                    disabled={savingSection === section.id}
                    className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-orange-500 disabled:opacity-40"
                  >
                    <Save size={13} />
                    {savingSection === section.id ? '저장 중...' : '저장'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
