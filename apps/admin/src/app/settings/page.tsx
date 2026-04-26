'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { Save, RefreshCw } from 'lucide-react';

interface SettingItem {
  key: string;
  value: string;
  label: string;
  description: string;
}

const SETTING_DEFS: { key: string; label: string; description: string }[] = [
  { key: 'site.name', label: '사이트 이름', description: '플랫폼 표시 이름' },
  { key: 'site.maxUploadSize', label: '최대 업로드 크기 (MB)', description: '파일 업로드 최대 용량' },
  { key: 'site.maxMessageLength', label: '최대 메시지 길이', description: '메시지 최대 문자 수' },
  { key: 'auth.sessionTimeout', label: '세션 타임아웃 (분)', description: '자동 로그아웃 시간' },
  { key: 'auth.maxLoginAttempts', label: '최대 로그인 시도', description: '계정 잠금 전 허용 횟수' },
  { key: 'notification.emailEnabled', label: '이메일 알림', description: '이메일 알림 활성화 (true/false)' },
  { key: 'recording.autoDelete', label: '녹화 자동 삭제 (일)', description: '녹화 파일 자동 삭제 기간' },
  { key: 'livekit.maxParticipants', label: '최대 화상 참가자', description: '화상 채널 최대 참가자 수' },
];

export default function SettingsPage() {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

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

  const handleSave = async () => {
    setSaving(true);
    setSaved(false);
    try {
      const entries = SETTING_DEFS.map((d) => ({
        key: d.key,
        value: settings[d.key] ?? '',
      }));
      const res = await fetch('/admin/api/v1/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: entries }),
      });
      if (res.ok) setSaved(true);
    } catch { /* ignore */ }
    setSaving(false);
    setTimeout(() => setSaved(false), 3000);
  };

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="settings" />
      <main className="flex-1 p-8">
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
          <div className="space-y-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="animate-pulse rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
                <div className="h-4 w-32 rounded bg-zinc-700" />
                <div className="mt-3 h-10 w-full rounded bg-zinc-700" />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            {SETTING_DEFS.map((def) => (
              <div key={def.key} className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
                <div className="mb-1 flex items-center gap-2">
                  <label className="text-sm font-medium text-white">{def.label}</label>
                  <span className="rounded bg-zinc-700 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">{def.key}</span>
                </div>
                <p className="mb-3 text-xs text-zinc-500">{def.description}</p>
                <input
                  type="text"
                  value={settings[def.key] ?? ''}
                  onChange={(e) => setSettings({ ...settings, [def.key]: e.target.value })}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-zinc-500 focus:outline-none"
                  placeholder={def.label}
                />
              </div>
            ))}

            <div className="flex items-center gap-3 pt-4">
              <button
                onClick={handleSave}
                disabled={saving}
                className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-orange-500 disabled:opacity-40"
              >
                <Save size={14} />
                {saving ? '저장 중...' : '설정 저장'}
              </button>
              {saved && <span className="text-sm text-green-400">저장되었습니다</span>}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
