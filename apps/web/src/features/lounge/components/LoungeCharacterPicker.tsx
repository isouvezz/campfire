'use client';
import { useState } from 'react';
import { X } from 'lucide-react';
import { CHARACTER_PRESETS } from '../lib/lounge-presets';
import type { LoungeProfile } from '../hooks/useLoungeProfile';

interface Props {
  initialCharacter: string;
  initialColorHue: number;
  onSave: (profile: LoungeProfile) => Promise<void>;
  onClose: () => void;
  isSaving?: boolean;
}

export function LoungeCharacterPicker({ initialCharacter, initialColorHue, onSave, onClose, isSaving }: Props) {
  const [selected, setSelected] = useState(initialCharacter);
  const [hue, setHue] = useState(initialColorHue);

  const selectedPreset = CHARACTER_PRESETS.find((c) => c.id === selected) ?? CHARACTER_PRESETS[0];

  async function handleSave() {
    await onSave({ character: selected, colorHue: hue });
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      <div
        className="flex w-[360px] max-w-[95vw] flex-col gap-4 rounded-xl bg-surface p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="캐릭터 선택"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground-strong">캐릭터 선택</h3>
          <button
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-control hover:text-foreground-strong"
            aria-label="닫기"
          >
            <X size={16} />
          </button>
        </div>

        {/* Character grid */}
        <div className="grid grid-cols-4 gap-2">
          {CHARACTER_PRESETS.map((preset) => (
            <button
              key={preset.id}
              onClick={() => setSelected(preset.id)}
              className={`flex flex-col items-center gap-1 rounded-lg border p-2 transition-colors ${
                selected === preset.id
                  ? 'border-orange-500 bg-orange-500/10'
                  : 'border-control bg-surface-panel hover:border-control-strong'
              }`}
              aria-label={preset.label}
              aria-pressed={selected === preset.id}
            >
              <div className="relative h-10 w-10 overflow-hidden rounded">
                  <img
                  src={preset.previewPath}
                  alt={preset.label}
                  className="h-full w-full object-cover"
                  style={{ filter: hue !== 0 && selected === preset.id ? `hue-rotate(${hue}deg)` : undefined }}
                />
              </div>
              <span className="max-w-full truncate text-[10px] text-muted-foreground">{preset.label}</span>
            </button>
          ))}
        </div>

        {/* Live preview */}
        {selectedPreset && (
          <div className="flex items-center gap-3 rounded-lg bg-surface-panel p-3">
            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-modal">
                <img
                src={selectedPreset.previewPath}
                alt="미리보기"
                className="h-full w-full object-cover"
                style={{ filter: hue !== 0 ? `hue-rotate(${hue}deg)` : undefined }}
              />
            </div>
            <div className="flex-1">
              <p className="text-xs font-medium text-hover-foreground">{selectedPreset.label}</p>
              <p className="text-[10px] text-subtle-foreground">색상 {hue}°</p>
            </div>
          </div>
        )}

        {/* Hue slider */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            색상 (hue-rotate)
          </label>
          <input
            type="range"
            min={0}
            max={360}
            value={hue}
            onChange={(e) => setHue(Number(e.target.value))}
            className="w-full accent-orange-500"
            aria-label="색상 슬라이더"
          />
          <div className="flex justify-between text-[10px] text-faint-foreground">
            <span>0°</span>
            <span>{hue}°</span>
            <span>360°</span>
          </div>
        </div>

        <button
          onClick={handleSave}
          disabled={isSaving}
          className="rounded-lg bg-orange-600 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving ? '저장 중…' : '저장'}
        </button>
      </div>
    </div>
  );
}
