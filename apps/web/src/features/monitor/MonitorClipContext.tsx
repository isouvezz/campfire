'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useMonitorClipRequester } from './hooks/useMonitorClipRequester';
import { MonitorClipModal } from './components/MonitorClipModal';

interface MonitorClipCtx {
  /** 뷰어가 현재 클래스에서 모니터 클립을 요청할 수 있는가(ADMIN 또는 MANAGER). */
  canRequest: boolean;
  /** 요청 진행 중인 대상 userId(해당 버튼만 disable). */
  pendingTargetId: string | null;
  /** 대상 사용자의 모니터 클립 요청. classId는 provider가 보유. */
  request: (targetUserId: string, targetName: string) => void;
}

const Ctx = createContext<MonitorClipCtx>({ canRequest: false, pendingTargetId: null, request: () => {} });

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
  children,
}: {
  classId: string | null;
  canRequest: boolean;
  children: ReactNode;
}) {
  const { request: doRequest, pending, ready, clearReady } = useMonitorClipRequester();
  const { toast } = useToast();
  const [target, setTarget] = useState<{ requestId: string; userName: string } | null>(null);
  const [pendingTargetId, setPendingTargetId] = useState<string | null>(null);

  // 요청 lifecycle(녹화·업로드·통지)이 끝나(pending=false) 버튼을 다시 활성화.
  useEffect(() => {
    if (!pending) setPendingTargetId(null);
  }, [pending]);

  async function request(targetUserId: string, targetName: string): Promise<void> {
    if (!classId || !canRequest) return;
    setPendingTargetId(targetUserId);
    const requestId = await doRequest(targetUserId, classId);
    if (requestId) setTarget({ requestId, userName: targetName });
    else { setPendingTargetId(null); toast('영상 캡쳐 요청에 실패했습니다. 다시 시도해 주세요.', 'error'); }
  }

  // 클래스 컨텍스트가 없으면(예: 클래스 미선택) 버튼 자체를 숨겨 무동작 클릭을 방지.
  const effectiveCanRequest = canRequest && !!classId;

  return (
    <Ctx.Provider value={{ canRequest: effectiveCanRequest, pendingTargetId, request }}>
      {children}
      {target && ready && ready.requestId === target.requestId && (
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
