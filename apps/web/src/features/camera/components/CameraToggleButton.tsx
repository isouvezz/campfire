'use client';

import { useState } from 'react';
import { Camera, CameraOff } from 'lucide-react';
import { useCameraStore } from '../store';
import { CameraOsBlockedModal } from './CameraOsBlockedModal';
import { CameraDeviceMenu } from './CameraDeviceMenu';

/**
 * AppShell 상단 영구 카메라 토글 버튼.
 *
 * - userEnabled=true & localEnabled=true: 켜짐 표시 (회색)
 * - userEnabled=false: 사용자가 끔 (중성 회색)
 * - permissionState='denied': 차단 표시 (빨강), 클릭 시 안내 모달
 *
 * 권한 거부 사용자의 재진입점 (Spec §3 R2).
 */
export function CameraToggleButton() {
  const userEnabled = useCameraStore((s) => s.userEnabled);
  const permissionState = useCameraStore((s) => s.permissionState);
  const localEnabled = useCameraStore((s) => s.localEnabled);
  const setUserEnabled = useCameraStore((s) => s.setUserEnabled);
  const [modalOpen, setModalOpen] = useState(false);

  const isBlocked = permissionState === 'denied';
  const isOn = userEnabled && localEnabled;

  function handleClick() {
    if (isBlocked) {
      setModalOpen(true);
      return;
    }
    setUserEnabled(!userEnabled);
  }

  const Icon = isOn ? Camera : CameraOff;
  const buttonClass = isBlocked
    ? 'rounded-lg p-2.5 text-red-400 hover:bg-zinc-800 hover:text-red-300'
    : userEnabled
      ? 'rounded-lg p-2.5 text-zinc-300 hover:bg-zinc-800 hover:text-white'
      : 'rounded-lg p-2.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300';
  const label = isBlocked
    ? '카메라 권한이 차단됨 — 클릭으로 안내 보기'
    : userEnabled
      ? '카메라 끄기'
      : '카메라 켜기';

  return (
    <>
      <div className="flex items-center">
        <button onClick={handleClick} className={buttonClass} aria-label={label} title={label}>
          <Icon size={18} />
        </button>
        {!isBlocked && <CameraDeviceMenu />}
      </div>
      {modalOpen && <CameraOsBlockedModal onClose={() => setModalOpen(false)} />}
    </>
  );
}
