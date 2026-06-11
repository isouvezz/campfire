'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { X, Check, Camera, Key, UserX, Sun, Moon, Monitor } from 'lucide-react';
import { useTheme } from 'next-themes';
import { ROLE_LABELS, type ClassRole } from '@campfire/shared';
import { Avatar } from './Avatar';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useToast } from './Toast';
import { useBlockStore } from '@/features/chat/blockStore';
import { isDesktop, getDesktopAppVersion } from '@/lib/desktop-bridge';

interface ProfileSettingsModalProps {
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  userAvatarUrl?: string | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdateProfile: (data: { name?: string; avatarUrl?: string | null }) => void;
  onReplayTutorial?: () => void;
}

export function ProfileSettingsModal({
  userId,
  userName,
  userEmail,
  userRole,
  userAvatarUrl,
  isOpen,
  onClose,
  onUpdateProfile,
  onReplayTutorial,
}: ProfileSettingsModalProps) {
  const { theme, setTheme } = useTheme();
  const [name, setName] = useState(userName);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(userAvatarUrl ?? null);
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showPasswordSection, setShowPasswordSection] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  // 차단한 사용자 — store가 단일 소스. 모달 열릴 때 서버와 동기화 + 이름 표시용 프로필 조회.
  const blockedUserIds = useBlockStore((s) => s.blockedUserIds);
  const [blockedNames, setBlockedNames] = useState<Record<string, string>>({});

  useEscClose(onClose);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();

  useEffect(() => { setName(userName); }, [userName]);
  useEffect(() => { setAvatarUrl(userAvatarUrl ?? null); }, [userAvatarUrl]);

  // 모달 열릴 때 차단 목록 서버 동기화(낙관적 store와 정합) + 각 사용자 이름 조회.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetch('/api/v1/blocks')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json?.data) return;
        useBlockStore.getState().setBlockedUserIds(json.data.blockedUserIds ?? []);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [isOpen]);

  // 차단 목록의 이름 채우기 — 아직 모르는 id만 조회.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const missing = blockedUserIds.filter((id) => !(id in blockedNames));
    if (missing.length === 0) return;
    Promise.all(
      missing.map((id) =>
        fetch(`/api/v1/users/${id}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((json) => [id, (json?.data?.name as string) ?? id] as const)
          .catch(() => [id, id] as const),
      ),
    ).then((pairs) => {
      if (cancelled) return;
      setBlockedNames((prev) => ({ ...prev, ...Object.fromEntries(pairs) }));
    });
    return () => { cancelled = true; };
  }, [isOpen, blockedUserIds, blockedNames]);

  async function handleUnblock(userId: string) {
    const store = useBlockStore.getState();
    store.removeBlock(userId);
    try {
      const res = await fetch(`/api/v1/blocks/${userId}`, { method: 'DELETE' });
      if (res.ok) {
        toast('차단을 해제했습니다', 'success');
      } else {
        store.addBlock(userId);
        toast('차단 해제에 실패했습니다', 'error');
      }
    } catch {
      store.addBlock(userId);
      toast('네트워크 오류', 'error');
    }
  }

  if (!isOpen) return null;

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast('이미지 파일만 업로드할 수 있습니다', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast('이미지 크기는 5MB 이하여야 합니다', 'error');
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/v1/upload', { method: 'POST', body: formData });
      if (res.ok) {
        const json = await res.json() as { data: { url: string } };
        setAvatarUrl(json.data.url);
      } else {
        toast('이미지 업로드에 실패했습니다', 'error');
      }
    } catch {
      toast('네트워크 오류', 'error');
    }
    setIsUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleSave() {
    const trimmedName = name.trim();
    const nameChanged = trimmedName && trimmedName !== userName;
    const avatarChanged = avatarUrl !== (userAvatarUrl ?? null);

    if (!nameChanged && !avatarChanged) {
      onClose();
      return;
    }

    setIsSaving(true);
    try {
      const body: Record<string, unknown> = {};
      if (nameChanged) body['name'] = trimmedName;
      if (avatarChanged) body['avatarUrl'] = avatarUrl;

      const res = await fetch('/api/v1/users/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        onUpdateProfile({
          ...(nameChanged ? { name: trimmedName } : {}),
          ...(avatarChanged ? { avatarUrl } : {}),
        });
        toast('프로필이 업데이트되었습니다', 'success');
        onClose();
      } else {
        const err = await res.json() as { error?: { message?: string } };
        toast(err.error?.message ?? '저장 실패', 'error');
      }
    } catch {
      toast('네트워크 오류', 'error');
    }
    setIsSaving(false);
  }

  async function handleChangePassword() {
    if (newPassword.length < 8) {
      toast('새 비밀번호는 8자 이상이어야 합니다', 'error');
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      toast('새 비밀번호 확인이 일치하지 않습니다', 'error');
      return;
    }

    setIsChangingPassword(true);
    try {
      const res = await fetch('/api/v1/users/me/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (res.ok) {
        toast('비밀번호가 변경되었습니다', 'success');
        setCurrentPassword('');
        setNewPassword('');
        setNewPasswordConfirm('');
        setShowPasswordSection(false);
      } else {
        const err = await res.json() as { error?: { message?: string } };
        toast(err.error?.message ?? '비밀번호 변경 실패', 'error');
      }
    } catch {
      toast('네트워크 오류', 'error');
    }
    setIsChangingPassword(false);
  }

  return (
    <>
      <div className="fixed inset-0 z-[100] bg-black/60 animate-fade-in" onClick={onClose} />
      <div ref={focusTrapRef} role="dialog" aria-modal="true" aria-label="프로필 설정" className="fixed left-1/2 top-1/2 z-[100] w-[calc(100vw-2rem)] max-w-md max-h-[90vh] overflow-y-auto -translate-x-1/2 -translate-y-1/2 animate-fade-in rounded-xl border border-border-strong bg-surface shadow-2xl">
        {/* 헤더 */}
        <div className="flex items-center justify-between border-b border-border-strong px-6 py-4">
          <h2 className="text-lg font-semibold text-foreground-strong">프로필 설정</h2>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-hover hover:text-foreground-strong" aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        {/* 아바타 + 업로드 */}
        <div className="flex flex-col items-center gap-3 px-6 py-6">
          <div className="relative">
            <Avatar userId={userId} name={name || userName} avatarUrl={avatarUrl} size="lg" />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-orange-600 text-white shadow-md transition-colors hover:bg-orange-500 disabled:opacity-50"
              aria-label="아바타 변경"
            >
              {isUploading ? (
                <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
                  <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                  <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
                </svg>
              ) : (
                <Camera size={14} />
              )}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              onChange={handleAvatarUpload}
              className="hidden"
            />
          </div>
          {avatarUrl && (
            <button
              onClick={() => setAvatarUrl(null)}
              className="text-xs text-subtle-foreground hover:text-hover-foreground"
            >
              아바타 제거
            </button>
          )}
          <div className="text-center">
            <div className="text-lg font-medium text-foreground-strong">{name || userName}</div>
            <div className="text-sm text-subtle-foreground">{userEmail}</div>
          </div>
        </div>

        {/* 설정 폼 */}
        <div className="space-y-4 border-t border-border-strong px-6 py-4">
          <div>
            <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted-foreground">테마</label>
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-hover/60 p-1">
              {([
                { value: 'light', label: '라이트', Icon: Sun },
                { value: 'dark', label: '다크', Icon: Moon },
                { value: 'system', label: '시스템', Icon: Monitor },
              ] as const).map((opt) => {
                const active = theme === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setTheme(opt.value)}
                    aria-pressed={active}
                    className={`flex flex-col items-center gap-1.5 rounded-lg py-2.5 text-xs font-medium transition-all ${
                      active
                        ? 'bg-surface-raised text-campfire-500 shadow-sm ring-1 ring-border'
                        : 'text-muted-foreground hover:text-foreground-strong'
                    }`}
                  >
                    <opt.Icon size={18} strokeWidth={2} />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <label htmlFor="profile-name" className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted-foreground">
              표시 이름
            </label>
            <input
              id="profile-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-control/80 bg-hover/80 px-3.5 py-2.5 text-sm text-foreground-strong transition-colors focus:border-orange-500/60 focus:outline-none focus:ring-1 focus:ring-orange-500/40"
              maxLength={30}
            />
            <p className="mt-1 text-right text-[10px] text-faint-foreground">{name.length}/30</p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted-foreground">역할</label>
            <div className="rounded-lg border border-control/80 bg-hover/50 px-3.5 py-2.5 text-sm text-muted-foreground">
              {userRole === 'ADMIN' ? '관리자' : ROLE_LABELS[userRole as ClassRole] ?? '수강생'}
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowPasswordSection((v) => !v)}
              className="flex w-full items-center justify-between rounded-lg border border-control/80 bg-hover/50 px-3.5 py-2.5 text-sm text-hover-foreground transition-colors hover:border-control-strong hover:bg-hover"
            >
              <span className="flex items-center gap-2">
                <Key size={14} />
                비밀번호 변경
              </span>
              <span className="text-xs text-subtle-foreground">{showPasswordSection ? '닫기' : '열기'}</span>
            </button>

            {showPasswordSection && (
              <div className="mt-3 space-y-2.5 rounded-lg border border-control/80 bg-modal/30 p-3.5">
                <div>
                  <label htmlFor="cur-pw" className="mb-1 block text-[11px] font-medium text-muted-foreground">현재 비밀번호</label>
                  <input
                    id="cur-pw"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                    className="w-full rounded-md border border-control/80 bg-hover/80 px-3 py-2 text-sm text-foreground-strong focus:border-orange-500/60 focus:outline-none focus:ring-1 focus:ring-orange-500/40"
                  />
                </div>
                <div>
                  <label htmlFor="new-pw" className="mb-1 block text-[11px] font-medium text-muted-foreground">새 비밀번호 (8자 이상)</label>
                  <input
                    id="new-pw"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    className="w-full rounded-md border border-control/80 bg-hover/80 px-3 py-2 text-sm text-foreground-strong focus:border-orange-500/60 focus:outline-none focus:ring-1 focus:ring-orange-500/40"
                  />
                </div>
                <div>
                  <label htmlFor="new-pw-confirm" className="mb-1 block text-[11px] font-medium text-muted-foreground">새 비밀번호 확인</label>
                  <input
                    id="new-pw-confirm"
                    type="password"
                    value={newPasswordConfirm}
                    onChange={(e) => setNewPasswordConfirm(e.target.value)}
                    autoComplete="new-password"
                    className="w-full rounded-md border border-control/80 bg-hover/80 px-3 py-2 text-sm text-foreground-strong focus:border-orange-500/60 focus:outline-none focus:ring-1 focus:ring-orange-500/40"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleChangePassword}
                  disabled={isChangingPassword || !currentPassword || !newPassword || !newPasswordConfirm}
                  className="mt-1 w-full rounded-md bg-orange-600 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-500 disabled:opacity-50"
                >
                  {isChangingPassword ? '변경 중…' : '비밀번호 변경'}
                </button>
              </div>
            )}
          </div>

          {/* 차단한 사용자 */}
          <div>
            <label className="mb-1.5 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <UserX size={14} />
              차단한 사용자
            </label>
            {blockedUserIds.length === 0 ? (
              <div className="rounded-lg border border-control/80 bg-hover/50 px-3.5 py-2.5 text-sm text-subtle-foreground">
                차단한 사용자가 없습니다.
              </div>
            ) : (
              <ul className="space-y-1.5">
                {blockedUserIds.map((id) => (
                  <li
                    key={id}
                    className="flex items-center justify-between rounded-lg border border-control/80 bg-hover/50 px-3.5 py-2"
                  >
                    <span className="truncate text-sm text-hover-foreground">{blockedNames[id] ?? id}</span>
                    <button
                      type="button"
                      onClick={() => handleUnblock(id)}
                      className="ml-2 shrink-0 rounded-md bg-control px-2.5 py-1 text-xs text-foreground-bright transition-colors hover:bg-control-strong"
                    >
                      차단 해제
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* 튜토리얼 다시 보기 */}
          {onReplayTutorial && (
            <div>
              <button
                type="button"
                onClick={() => { onClose(); onReplayTutorial(); }}
                className="flex w-full items-center justify-between rounded-lg border border-control/80 bg-hover/50 px-3.5 py-2.5 text-sm text-hover-foreground transition-colors hover:border-control-strong hover:bg-hover"
              >
                <span>튜토리얼 다시 보기</span>
                <span className="text-xs text-subtle-foreground">서비스 사용 안내</span>
              </button>
            </div>
          )}
        </div>

        {/* 버튼 — 회원 탈퇴는 별도 섹션 없이 좌측에 작게(앱 심사용 진입점). */}
        <div className="flex items-center justify-between gap-2 border-t border-border-strong px-6 py-4">
          <div className="flex flex-col items-start gap-1">
            <Link
              href="/account/delete"
              onClick={onClose}
              className="text-xs text-faint-foreground transition-colors hover:text-red-500 hover:underline"
            >
              회원 탈퇴
            </Link>
            {isDesktop() && getDesktopAppVersion() && (
              <span className="text-[11px] text-faint-foreground select-all">데스크톱 v{getDesktopAppVersion()}</span>
            )}
          </div>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="rounded-lg bg-hover px-4 py-2.5 text-sm text-hover-foreground transition-colors hover:bg-control"
            >
              취소
            </button>
            <button
              onClick={handleSave}
              disabled={isSaving || isUploading || !name.trim()}
              className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-orange-500 disabled:opacity-50"
            >
              <Check size={14} />
              <span>{isSaving ? '저장 중...' : '저장'}</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
