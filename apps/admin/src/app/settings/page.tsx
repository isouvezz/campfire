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
    icon: '\uD83D\uDCC1',
    title: '\uD30C\uC77C \uC124\uC815',
    settings: [
      { key: 'site.maxUploadSize', label: '\uCD5C\uB300 \uC5C5\uB85C\uB4DC \uD06C\uAE30 (MB)', description: '\uD30C\uC77C \uC5C5\uB85C\uB4DC \uC2DC \uD5C8\uC6A9\uB418\uB294 \uCD5C\uB300 \uC6A9\uB7C9\uC744 MB \uB2E8\uC704\uB85C \uC124\uC815\uD569\uB2C8\uB2E4.', type: 'number' },
      { key: 'site.allowedFileTypes', label: '\uD5C8\uC6A9 \uD30C\uC77C \uD0C0\uC785', description: '\uC5C5\uB85C\uB4DC \uAC00\uB2A5\uD55C \uD30C\uC77C \uD655\uC7A5\uC790 \uBAA9\uB85D (ex: jpg,png,pdf,mp4)', type: 'text' },
    ],
  },
  {
    id: 'class',
    icon: '\uD83D\uDC65',
    title: '\uD074\uB798\uC2A4 \uC124\uC815',
    settings: [
      { key: 'livekit.maxParticipants', label: '\uCD5C\uB300 \uD654\uC0C1 \uCC38\uAC00\uC790', description: '\uD654\uC0C1 \uCC44\uB110\uC5D0 \uB3D9\uC2DC \uCC38\uC5EC \uAC00\uB2A5\uD55C \uCD5C\uB300 \uC778\uC6D0\uC785\uB2C8\uB2E4.', type: 'number' },
      { key: 'site.maxMessageLength', label: '\uCD5C\uB300 \uBA54\uC2DC\uC9C0 \uAE38\uC774', description: '\uCC44\uD305 \uBA54\uC2DC\uC9C0 \uD55C \uAC74\uC758 \uCD5C\uB300 \uBB38\uC790 \uC218\uC785\uB2C8\uB2E4.', type: 'number' },
    ],
  },
  {
    id: 'recording',
    icon: '\uD83C\uDFA5',
    title: '\uB179\uD654 \uC124\uC815',
    settings: [
      { key: 'recording.enabled', label: '\uB179\uD654 \uAE30\uB2A5', description: '\uD654\uC0C1 \uCC44\uB110 \uB179\uD654 \uAE30\uB2A5\uC744 \uD65C\uC131\uD654\uD569\uB2C8\uB2E4.', type: 'boolean' },
      { key: 'recording.autoDelete', label: '\uB179\uD654 \uC790\uB3D9 \uC0AD\uC81C (\uC77C)', description: '\uB179\uD654 \uD30C\uC77C\uC744 \uC790\uB3D9\uC73C\uB85C \uC0AD\uC81C\uD558\uB294 \uAE30\uAC04 (\uC77C \uB2E8\uC704). 0\uC774\uBA74 \uC790\uB3D9 \uC0AD\uC81C\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.', type: 'number' },
    ],
  },
  {
    id: 'system',
    icon: '\u2699\uFE0F',
    title: '\uC2DC\uC2A4\uD15C',
    settings: [
      { key: 'site.name', label: '\uC0AC\uC774\uD2B8 \uC774\uB984', description: '\uD50C\uB7AB\uD3FC\uC5D0 \uD45C\uC2DC\uB418\uB294 \uC774\uB984\uC785\uB2C8\uB2E4.', type: 'text' },
      { key: 'auth.sessionTimeout', label: '\uC138\uC158 \uD0C0\uC784\uC544\uC6C3 (\uBD84)', description: '\uBE44\uD65C\uB3D9 \uC2DC \uC790\uB3D9 \uB85C\uADF8\uC544\uC6C3\uB418\uB294 \uC2DC\uAC04 (\uBD84 \uB2E8\uC704)\uC785\uB2C8\uB2E4.', type: 'number' },
      { key: 'auth.maxLoginAttempts', label: '\uCD5C\uB300 \uB85C\uADF8\uC778 \uC2DC\uB3C4', description: '\uACC4\uC815 \uC7A0\uAE08 \uC804 \uD5C8\uC6A9\uB418\uB294 \uB85C\uADF8\uC778 \uC2DC\uB3C4 \uD69F\uC218\uC785\uB2C8\uB2E4.', type: 'number' },
      { key: 'notification.emailEnabled', label: '\uC774\uBA54\uC77C \uC54C\uB9BC', description: '\uC774\uBA54\uC77C \uC54C\uB9BC \uBC1C\uC1A1 \uAE30\uB2A5\uC744 \uD65C\uC131\uD654\uD569\uB2C8\uB2E4.', type: 'boolean' },
      { key: 'maintenance.mode', label: '\uC720\uC9C0\uBCF4\uC218 \uBAA8\uB4DC', description: '\uD65C\uC131\uD654 \uC2DC \uAD00\uB9AC\uC790 \uC678 \uC811\uADFC\uC774 \uCC28\uB2E8\uB429\uB2C8\uB2E4.', type: 'boolean' },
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
      const entries = section.settings.map((d) => ({
        key: d.key,
        value: settings[d.key] ?? '',
      }));
      const res = await fetch('/admin/api/v1/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: entries }),
      });
      if (res.ok) {
        toast(`${section.title} \uC800\uC7A5\uB418\uC5C8\uC2B5\uB2C8\uB2E4`, 'success');
      } else {
        toast('\uC800\uC7A5\uC5D0 \uC2E4\uD328\uD588\uC2B5\uB2C8\uB2E4', 'error');
      }
    } catch {
      toast('\uC800\uC7A5\uC5D0 \uC2E4\uD328\uD588\uC2B5\uB2C8\uB2E4', 'error');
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
              {isBoolTrue(def.key) ? '\uD65C\uC131' : '\uBE44\uD65C\uC131'}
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
            <h1 className="text-2xl font-bold text-white">\uC2DC\uC2A4\uD15C \uC124\uC815</h1>
            <p className="mt-1 text-sm text-zinc-500">\uD50C\uB7AB\uD3FC \uC804\uC5ED \uC124\uC815 \uAD00\uB9AC</p>
          </div>
          <button onClick={loadSettings} className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-2 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-white">
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            \uC0C8\uB85C\uACE0\uCE68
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
                    {savingSection === section.id ? '\uC800\uC7A5 \uC911...' : '\uC800\uC7A5'}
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
