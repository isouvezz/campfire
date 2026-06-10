'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/Toast';
import { useMonitorClipRequester } from './hooks/useMonitorClipRequester';
import { MonitorClipModal } from './components/MonitorClipModal';
import { MonitorClipConfirmDialog } from './components/MonitorClipConfirmDialog';

interface MonitorClipCtx {
  /** 뷰어가 현재 클래스에서 모니터 클립을 요청할 수 있는가(ADMIN/MANAGER + 자동캡쳐 ON). */
  canRequest: boolean;
  /** 과거 캡쳐 클립 목록을 볼 수 있는가(ADMIN/MANAGER — 자동캡쳐 OFF여도 과거분 열람 허용). */
  canViewClips: boolean;
  /** 요청 진행 중인 대상 userId(해당 버튼만 disable). */
  pendingTargetId: string | null;
  /** 대상 사용자의 모니터 클립 요청. classId는 provider가 보유. */
  request: (targetUserId: string, targetName: string) => void;
  /** 과거 캡쳐 클립 목록("모니터 클립" 탭)으로 이동. */
  viewClips: () => void;
}

const Ctx = createContext<MonitorClipCtx>({ canRequest: false, canViewClips: false, pendingTargetId: null, request: () => {}, viewClips: () => {} });

/** 어떤 프로필 팝업에서든 모니터 클립을 요청할 수 있게 하는 컨텍스트(앱 최상위 1회 마운트). */
export function useMonitorClip(): MonitorClipCtx {
  return useContext(Ctx);
}

/**
 * 앱 최상위(AppShell)에 1회 마운트 — 요청 소켓 훅과 결과 모달을 단일 인스턴스로 보유.
 * canRequest/classId는 현재 클래스 컨텍스트에서 주입. 패널마다 소켓을 새로 열던 문제 제거.
 */
export function MonitorClipProvider({
  classId,
  canRequest,
  canView,
  getUserStatus,
  children,
}: {
  classId: string | null;
  canRequest: boolean;
  /** ADMIN/MANAGER 여부(자동캡쳐 설정과 무관) — 과거 클립 열람 게이트. */
  canView: boolean;
  /** 대상의 presence 상태(online/idle/dnd/offline). 오프라인 즉시 감지에 사용. */
  getUserStatus: (userId: string) => string;
  children: ReactNode;
}) {
  const { request: doRequest, pending, ready, clearReady } = useMonitorClipRequester();
  const { toast } = useToast();
  const router = useRouter();
  const [target, setTarget] = useState<{ requestId: string; userName: string } | null>(null);
  const [pendingTargetId, setPendingTargetId] = useState<string | null>(null);
  // 캡쳐 전 설명·확인 다이얼로그 대상.
  const [confirm, setConfirm] = useState<{ userId: string; userName: string } | null>(null);

  // 요청 lifecycle(녹화·업로드·통지)이 끝나(pending=false) 버튼을 다시 활성화.
  useEffect(() => {
    if (!pending) setPendingTargetId(null);
  }, [pending]);

  // 결과 모달이 뜨면 확인 다이얼로그는 닫는다.
  const resultShowing = !!(target && ready && ready.requestId === target.requestId);
  useEffect(() => {
    if (resultShowing) setConfirm(null);
  }, [resultShowing]);

  // 아이콘 클릭 → 즉시 캡쳐가 아니라 확인 다이얼로그를 연다.
  function request(targetUserId: string, targetName: string): void {
    if (!classId || !canRequest) return;
    setConfirm({ userId: targetUserId, userName: targetName });
  }

  // 다이얼로그의 "캡쳐하기" — 실제 녹화 요청. 버튼 로딩은 pendingTargetId로 표시.
  async function runCapture(): Promise<void> {
    if (!confirm || !classId) return;
    const t = confirm;
    // 1차: 매니저 클라 presence로 즉시 오프라인 감지(네트워크 없이).
    if (getUserStatus(t.userId) === 'offline') {
      toast(`${t.userName || '상대'}님이 접속 중이 아니라 영상 캡쳐를 할 수 없어요.`, 'error');
      setConfirm(null);
      return;
    }
    setPendingTargetId(t.userId);
    // 2차: 서버 권위 라이브니스(presence stale 보완) → offline이면 행 생성 없이 즉시 안내.
    const res = await doRequest(t.userId, classId);
    if (res.kind === 'ok') { setTarget({ requestId: res.requestId, userName: t.userName }); return; }
    setPendingTargetId(null);
    setConfirm(null);
    if (res.kind === 'offline') {
      toast(`${t.userName || '상대'}님이 캠프파이어에 접속 중이 아니라 영상 캡쳐를 할 수 없어요.`, 'error');
    } else {
      toast('영상 캡쳐 요청에 실패했어요. 다시 시도해 주세요.', 'error');
    }
  }

  // 클래스 컨텍스트가 없으면(예: 클래스 미선택) 버튼 자체를 숨겨 무동작 클릭을 방지.
  const effectiveCanRequest = canRequest && !!classId;
  const canViewClips = canView && !!classId;

  function viewClips(): void {
    if (classId) router.push(`/c/${classId}/captures?tab=clips`);
  }

  const capturing = !!confirm && pendingTargetId === confirm.userId;

  return (
    <Ctx.Provider value={{ canRequest: effectiveCanRequest, canViewClips, pendingTargetId, request, viewClips }}>
      {children}
      {confirm && !resultShowing && (
        <MonitorClipConfirmDialog
          userName={confirm.userName}
          loading={capturing}
          onConfirm={runCapture}
          onCancel={() => setConfirm(null)}
        />
      )}
      {resultShowing && target && ready && (
        <MonitorClipModal
          requestId={target.requestId}
          status={ready.status}
          userName={target.userName}
          onClose={() => { clearReady(); setTarget(null); }}
        />
      )}
    </Ctx.Provider>
  );
}
