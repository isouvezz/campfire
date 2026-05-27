'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { AdminSidebar } from '@/components/AdminSidebar';
import { useToast } from '@/components/Toast';
import { Breadcrumb } from '@/components/Breadcrumb';
import { Save, RefreshCw, Minus, Plus, Trash2, Video, Upload } from 'lucide-react';

interface SettingDef {
  key: string;
  label: string;
  description: string;
  type: 'text' | 'number' | 'boolean' | 'logo-mode' | 'logo-image';
  unwired?: boolean;
  // helper의 default fallback 값 — DB가 비어 있을 때 실제 적용되는 값을 사용자에게 안내한다.
  // (web/src/lib/system-settings.ts와 일치 유지)
  defaultDisplay?: string;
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
      { key: 'site.maxUploadSize', label: '최대 업로드 크기 (MB)', description: '파일 업로드 시 허용되는 최대 용량을 MB 단위로 설정합니다. 비워두거나 0/음수면 기본값이 적용됩니다.', type: 'number', defaultDisplay: '25 MB' },
      { key: 'site.allowedFileTypes', label: '허용 파일 타입', description: '업로드 가능한 파일 확장자 목록 (예: jpg,png,pdf). 비워두면 표준 파일 형식이 허용됩니다.', type: 'text', defaultDisplay: '표준 16개 확장자 (jpg, png, gif, webp, pdf, txt, csv, json, zip, gz, doc, docx, xls, xlsx, ppt, pptx)' },
    ],
  },
  {
    id: 'class',
    icon: '👥',
    title: '클래스 설정',
    settings: [
      { key: 'livekit.maxParticipants', label: '최대 화상 참가자', description: '화상 채널에 동시 참여 가능한 최대 인원입니다.', type: 'number', defaultDisplay: '300명' },
      { key: 'site.maxMessageLength', label: '최대 메시지 길이', description: '채팅 메시지 한 건의 최대 문자 수입니다 (절대 상한 2000자).', type: 'number', defaultDisplay: '2000자' },
    ],
  },
  {
    id: 'recording',
    icon: '🎥',
    title: '녹화 설정',
    settings: [
      { key: 'recording.enabled', label: '녹화 기능', description: '화상 채널 녹화 기능을 활성화합니다.', type: 'boolean', defaultDisplay: '활성' },
      { key: 'recording.autoDelete', label: '녹화 자동 삭제 (일)', description: '녹화 파일을 자동으로 삭제하는 기간 (일 단위). 0이면 자동 삭제하지 않습니다.', type: 'number', unwired: true },
    ],
  },
  {
    id: 'system',
    icon: '⚙️',
    title: '시스템',
    settings: [
      { key: 'site.name', label: '사이트 이름', description: '플랫폼에 표시되는 이름입니다.', type: 'text', defaultDisplay: 'Campfire' },
      { key: 'site.logoMode', label: '로고 표시 모드', description: '플랫폼 기본 로고를 텍스트(사이트 이름)로 표시할지 이미지로 표시할지 선택합니다. 클래스가 자체 브랜딩을 설정하지 않은 경우 이 값이 사용됩니다.', type: 'logo-mode', defaultDisplay: '텍스트 모드 (사이트 이름)' },
      { key: 'site.logoImage', label: '로고 이미지', description: '이미지 모드에서 사용할 로고 이미지를 업로드합니다 (jpg/png/webp, 최대 2MB).', type: 'logo-image' },
      { key: 'auth.sessionTimeout', label: '세션 타임아웃 (분)', description: '비활동 시 자동 로그아웃되는 시간 (분 단위)입니다.', type: 'number', unwired: true },
      { key: 'auth.maxLoginAttempts', label: '최대 로그인 시도', description: '계정 잠금 전 허용되는 로그인 시도 횟수입니다. 비워두거나 0/음수면 기본값이 적용됩니다 (1분 슬라이딩 윈도우).', type: 'number', defaultDisplay: '5회 / 1분 윈도우' },
      { key: 'notification.emailEnabled', label: '이메일 알림', description: '이메일 알림 발송 기능을 활성화합니다.', type: 'boolean', unwired: true },
      { key: 'maintenance.mode', label: '유지보수 모드', description: '활성화 시 관리자 외 접근이 차단됩니다.', type: 'boolean' },
    ],
  },
];

// helper의 default fallback이 적용되는 조건 — system-settings.ts의 readNumber/readString/readBoolean 분기와 일치한다.
function isUsingDefault(def: SettingDef, raw: string | undefined): boolean {
  if (raw === undefined || raw === null) return true;
  const trimmed = raw.trim();
  if (trimmed === '') return true;
  if (def.type === 'number') {
    const n = parseInt(trimmed, 10);
    if (!Number.isFinite(n) || n <= 0) return true;
  }
  if (def.type === 'boolean') {
    const v = trimmed.toLowerCase();
    if (v !== 'true' && v !== 'false' && v !== '1' && v !== '0' && v !== 'yes' && v !== 'no') return true;
  }
  if (def.type === 'logo-mode') {
    // getPlatformLogo()는 'image'가 아니면 'text'로 fallback — 즉 'image' 또는 'text' 외 값은 모두 default.
    if (trimmed !== 'image' && trimmed !== 'text') return true;
  }
  return false;
}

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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingSection, setSavingSection] = useState<string | null>(null);
  const { toast } = useToast();

  // LiveKit nodes array (separate from key-value settings)
  const [lkNodes, setLkNodes] = useState<{ id: string; label: string; url: string }[]>([]);
  const [savingNodes, setSavingNodes] = useState(false);

  // 로고 이미지 업로드 상태
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoFileInputRef = useRef<HTMLInputElement | null>(null);

  const loadSettings = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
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
        // livekit.nodes는 JSON 배열 문자열 — 파싱 실패 시 기본값 유지하고 사용자에게 경고.
        try {
          const nodesRaw = map['livekit.nodes'];
          if (nodesRaw) {
            const parsed = JSON.parse(nodesRaw);
            if (Array.isArray(parsed)) setLkNodes(parsed);
          }
        } catch (err) {
          console.warn('[settings] livekit.nodes JSON parse 실패', err);
          toast('LiveKit 노드 설정 데이터가 손상됐습니다 — 기본값 사용 중', 'error');
        }
      } else {
        setLoadError(`설정을 불러오지 못했습니다 (HTTP ${res.status})`);
      }
    } catch (err) {
      console.warn('[settings] load 실패', err);
      setLoadError('네트워크 오류로 설정을 불러오지 못했습니다');
    } finally {
      setIsLoading(false);
    }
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

  const handleSaveNodes = async () => {
    setSavingNodes(true);
    try {
      const valid = lkNodes.filter(n => n.url.trim());
      const res = await fetch('/admin/api/v1/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 'livekit.nodes': valid }),
      });
      if (res.ok) {
        toast('LiveKit 노드 설정이 저장되었습니다', 'success');
      } else {
        toast('저장 실패', 'error');
      }
    } catch { toast('저장 실패', 'error'); }
    setSavingNodes(false);
  };

  const addNode = () => {
    setLkNodes(prev => [...prev, { id: `node-${Date.now()}`, label: `LiveKit ${prev.length + 1}`, url: '' }]);
  };

  const removeNode = (idx: number) => {
    setLkNodes(prev => prev.filter((_, i) => i !== idx));
  };

  const updateNode = (idx: number, field: 'label' | 'url', value: string) => {
    setLkNodes(prev => prev.map((n, i) => i === idx ? { ...n, [field]: value } : n));
  };

  const updateSetting = (key: string, value: string) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const handleLogoUpload = async (file: File) => {
    setUploadingLogo(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/admin/api/v1/admin/branding/upload', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (json?.error?.message as string | undefined) ?? '업로드 실패';
        toast(msg, 'error');
        return;
      }
      const url = json?.data?.url as string | undefined;
      if (!url) {
        toast('응답에서 URL을 찾을 수 없습니다', 'error');
        return;
      }
      updateSetting('site.logoImage', url);
      toast('로고 이미지가 업로드되었습니다. "저장" 버튼을 눌러 적용하세요.', 'success');
    } catch (err) {
      console.warn('[settings] logo upload 실패', err);
      toast('업로드 실패', 'error');
    } finally {
      setUploadingLogo(false);
      if (logoFileInputRef.current) logoFileInputRef.current.value = '';
    }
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
            value={settings[def.key] ?? ''}
            onChange={(v) => updateSetting(def.key, v)}
          />
        );
      case 'logo-mode': {
        const current = settings[def.key] === 'image' ? 'image' : 'text';
        return (
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-sm text-zinc-300">
              <input
                type="radio"
                name="site.logoMode"
                value="text"
                checked={current === 'text'}
                onChange={() => updateSetting(def.key, 'text')}
                className="accent-orange-600"
              />
              텍스트
            </label>
            <label className="flex items-center gap-2 text-sm text-zinc-300">
              <input
                type="radio"
                name="site.logoMode"
                value="image"
                checked={current === 'image'}
                onChange={() => updateSetting(def.key, 'image')}
                className="accent-orange-600"
              />
              이미지
            </label>
          </div>
        );
      }
      case 'logo-image': {
        const mode = settings['site.logoMode'] === 'image' ? 'image' : 'text';
        if (mode !== 'image') {
          return <span className="text-xs text-zinc-500">로고 표시 모드를 &quot;이미지&quot;로 선택하면 업로드할 수 있습니다.</span>;
        }
        const currentUrl = settings[def.key]?.trim() ?? '';
        return (
          <div className="flex flex-col items-end gap-2">
            {currentUrl ? (
              <div className="relative h-12 w-32 overflow-hidden rounded border border-zinc-700 bg-zinc-900">
                <Image
                  src={currentUrl}
                  alt="현재 로고"
                  fill
                  unoptimized
                  className="object-contain"
                />
              </div>
            ) : (
              <span className="text-xs text-zinc-500">아직 업로드된 이미지가 없습니다.</span>
            )}
            <input
              ref={logoFileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleLogoUpload(f);
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => logoFileInputRef.current?.click()}
              disabled={uploadingLogo}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-700 hover:text-white disabled:opacity-40"
            >
              <Upload size={13} />
              {uploadingLogo ? '업로드 중...' : currentUrl ? '이미지 교체' : '이미지 업로드'}
            </button>
          </div>
        );
      }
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
            <p className="mt-1 text-xs text-amber-400/80">⚠ &quot;미연결&quot; 라벨이 붙은 설정은 UI만 존재하며 실제 동작에 반영되지 않습니다.</p>
          </div>
          <button onClick={loadSettings} className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-2 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-white">
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            새로고침
          </button>
        </div>

        {loadError && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-700/50 bg-red-950/40 px-4 py-3 text-sm text-red-300">
            {loadError}
          </div>
        )}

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
                <div className="border-b border-zinc-800 px-6 py-4">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                    <span>{section.icon}</span>
                    {section.title}
                  </h2>
                </div>
                <div className="divide-y divide-zinc-800/60 px-6">
                  {section.settings.map((def) => (
                    <div key={def.key} className="flex flex-col gap-3 py-5 md:flex-row md:items-start md:justify-between md:gap-8">
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <label className="text-sm font-medium text-white">{def.label}</label>
                          <span className="rounded bg-zinc-700/60 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">{def.key}</span>
                          {def.unwired && (
                            <span
                              className="rounded bg-amber-900/40 px-1.5 py-0.5 text-[10px] font-medium text-amber-400"
                              title="이 설정은 아직 코드에 연결되지 않았습니다. 저장은 가능하지만 동작에 영향이 없습니다."
                            >
                              미연결
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-zinc-500">{def.description}</p>
                        {def.defaultDisplay && !def.unwired && isUsingDefault(def, settings[def.key]) && (
                          <p className="mt-1 text-xs text-emerald-400/70">
                            ※ 기본값 적용 중: {def.defaultDisplay}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 pt-1">
                        {renderInput(def)}
                      </div>
                    </div>
                  ))}
                </div>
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

            {/* LiveKit 노드 관리 */}
            <div className="rounded-xl border border-zinc-800 bg-[#2c2e35]">
              <div className="border-b border-zinc-800 px-6 py-4">
                <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                  <Video size={18} className="text-orange-400" />
                  LiveKit 노드 관리
                </h2>
                <p className="mt-1 text-xs text-zinc-500">멀티 노드 구성 시 각 LiveKit 서버 엔드포인트를 등록합니다. 미등록 시 환경변수(LIVEKIT_HOST) 사용.</p>
              </div>
              <div className="px-6 py-4 space-y-3">
                {lkNodes.map((node, idx) => (
                  <div key={node.id} className="flex items-center gap-3">
                    <input
                      type="text"
                      value={node.label}
                      onChange={(e) => updateNode(idx, 'label', e.target.value)}
                      placeholder="노드 이름"
                      className="w-40 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-zinc-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={node.url}
                      onChange={(e) => updateNode(idx, 'url', e.target.value)}
                      placeholder="http://livekit-1:7880"
                      className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-zinc-500 focus:outline-none font-mono"
                    />
                    <button
                      onClick={() => removeNode(idx)}
                      className="rounded p-2 text-zinc-500 hover:bg-zinc-700 hover:text-red-400"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
                {lkNodes.length === 0 && (
                  <p className="py-4 text-center text-sm text-zinc-600">등록된 노드가 없습니다. 기본 환경변수(LIVEKIT_HOST)를 사용합니다.</p>
                )}
              </div>
              <div className="border-t border-zinc-800 px-6 py-3 flex items-center justify-between">
                <button
                  onClick={addNode}
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-white"
                >
                  <Plus size={13} /> 노드 추가
                </button>
                <button
                  onClick={handleSaveNodes}
                  disabled={savingNodes}
                  className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-orange-500 disabled:opacity-40"
                >
                  <Save size={13} />
                  {savingNodes ? '저장 중...' : '저장'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
