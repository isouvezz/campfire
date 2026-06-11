'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useParams, usePathname, useSearchParams } from 'next/navigation';
import { Menu, Search } from 'lucide-react';
import { SidebarShell } from './SidebarShell';
import { EdgeSwipeOpener } from './EdgeSwipeOpener';
import { ClassDropdown } from './ClassDropdown';
import { Logo } from './Logo';
import { ClassHomeButton } from './ClassHomeButton';
import { MentionToastStack } from './MentionToastStack';
import { shouldNotifyMention, notificationTarget, type MentionToastData } from '@/lib/mention-toast';
import { isMentionForUser } from '@/features/chat/hooks/_lib';
import { ActiveSidebar } from './ActiveSidebar';
import { ProfileFooter } from './ProfileFooter';
import { ClassEmptyPlaceholder } from './ClassEmptyPlaceholder';
import { tabFromPathname } from './tab-from-pathname';
import { writeLastActiveClassIdToCookie } from '@/lib/last-active-class';
import { buildDocumentTitle } from '@/lib/document-title';
import { resolveRoomSwitch } from '@/lib/room-switch';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ChatPanel } from '@/features/chat/components/ChatPanel';
import { VideoPanel } from '@/features/video/components/VideoPanel';
import { ClassMonitoringView } from '@/features/recordings/components/ClassMonitoringView';
import { useSocket } from '@/features/chat/hooks/useSocket';
import { useSustainedDisconnect } from '@/features/chat/hooks/useSustainedDisconnect';
import { useUnreadCounts } from '@/features/chat/hooks/useUnreadCounts';
import { usePresence } from '@/features/chat/hooks/usePresence';
import { SearchModal } from '@/features/chat/components/SearchModal';
import { SearchResultsView } from '@/features/chat/components/SearchResultsView';
import { resolveSearchResultNavigation } from '@/features/chat/components/_lib';
import { useVoiceChannel } from '@/features/voice/hooks/useVoiceChannel';
import { useThreadReplyNotifications } from '@/features/chat/hooks/useThreadReplyNotifications';
import { VoiceChannelView } from '@/features/voice/components/VoiceChannelView';
import { VoicePrejoinPanel } from '@/features/voice/components/VoicePrejoinPanel';
import { VoiceRoom } from '@/features/voice/components/VoiceRoom';
import { VoiceMobileBar } from '@/features/voice/components/VoiceMobileBar';
import { useLiveKit } from '@/features/video/hooks/useLiveKit';
import { useLectureAutoRejoin } from '@/features/video/hooks/useLectureAutoRejoin';
import { useToast } from '@/components/ui/Toast';
import { KeyboardShortcutsModal } from '@/components/ui/KeyboardShortcutsModal';
import { AlertDialog } from '@/components/ui/AlertDialog';
import { ClassSettingsModal } from '@/components/ui/ClassSettingsModal';
import { TAB_IDS, canEditClassSettings, type TabId as ClassSettingsTabId } from '@/components/ui/ClassSettingsModal/_lib';
import { DailyPopupViewer } from '@/components/ui/DailyPopupViewer';
import { ChannelSettingsModal } from '@/components/ui/ChannelSettingsModal';
import { useSession } from 'next-auth/react';
import type { EnrollmentDto, ChannelDto } from '@campfire/shared';
import { isLectureModerator, isManagementRole, isCameraNudgeTarget, mentionLinksToPlainText } from '@campfire/shared';
import { useTutorial } from '@/features/tutorial/useTutorial';
import { MESSAGE_LINK_PARAM } from '@/features/chat/components/_lib';
import { MonitorClipProvider } from '@/features/monitor/MonitorClipContext';
import { DesktopUpdateBanner } from './DesktopUpdateBanner';
import { useBlockStore } from '@/features/chat/blockStore';
import { useChannelFavorite } from '@/hooks/use-channel-favorite';
import { useChannelHide } from '@/hooks/use-channel-hide';
import { useClassBranding } from '@/hooks/useClassBranding';
import { useAutoIdle } from '@/hooks/useAutoIdle';
import { useCamera } from '@/features/camera/hooks/useCamera';
import { useCameraCapture } from '@/features/camera/hooks/useCameraCapture';
import { useCameraStore } from '@/features/camera/store';
import { useFacePresence } from '@/features/camera/hooks/useFacePresence';
import { CameraPiP } from '@/features/camera/components/CameraPiP';
import { CameraPromptModal } from '@/features/camera/components/CameraPromptModal';
import { setSelfStatus, isSelfDnd } from '@/lib/self-status';
import { getChannelLevel, hydrateMutedChannels, hydrateLevels, isSoundEnabled } from '@/lib/notification-settings';
import { playNotificationSound } from '@/lib/notification-sound';
import { isDesktop, onDesktopNavigate, pushBadge, requestFocusNavigate } from '@/lib/desktop-bridge';
import { isNativeMobile, initMobilePush, hideSplash, initStatusBar, initBackButton, pushBackHandler, hapticLight, onAppResume } from '@/lib/mobile-bridge';
import { connectionBannerState } from './connection-banner-state';

export function AppShell() {
  const router = useRouter();
  const params = useParams<{ classId?: string; channelId?: string }>();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // URL에서 라우트 파라미터 추출.
  // DM은 두 경로로 들어옴: 글로벌 /dm/{id} (클래스 컨텍스트 없음) 와
  // 인-클래스 /c/{classId}/dm/{id} (글로벌 경로가 redirect되는 실제 경로).
  // routeIsDm은 둘 다 인식해야 selectedChannel이 dmChannelInfo로 해소됨.
  // (인식 못 하면 channels.find로 떨어져 null → ChatInput disabled.)
  // routeClassId는 글로벌 DM만 undefined — 인-클래스 DM은 클래스 컨텍스트 유지.
  const routeIsGlobalDm = pathname.startsWith('/dm/');
  const routeIsClassDm = /^\/c\/[^/]+\/dm\//.test(pathname);
  const routeIsDm = routeIsGlobalDm || routeIsClassDm;
  const routeClassId = routeIsGlobalDm ? undefined : (params.classId === '_' ? undefined : params.classId);
  const routeChannelId = (params.channelId === '_' ? undefined : params.channelId);

  const { data: session } = useSession();
  const { toast } = useToast();
  const activeTab = tabFromPathname(pathname);
  const capturesActive = /^\/c\/[^/]+\/captures(\/|$)/.test(pathname);
  const [classes, setClasses] = useState<EnrollmentDto[]>([]);
  const [channels, setChannels] = useState<ChannelDto[]>([]);
  // 스켈레톤 게이트 — 첫 init 완료 전(클래스 선택기) / 채널 fetch 진행 중(채널목록·채팅 헤더).
  const [bootstrapped, setBootstrapped] = useState(false);
  const [channelsLoading, setChannelsLoading] = useState(true);
  const [channelFetchError, setChannelFetchError] = useState(false);
  const [channelFetchNonce, setChannelFetchNonce] = useState(0);

  // URL 기반 선택 — 라우트 파라미터에서 파생 (재마운트 없음)
  const selectedClassId = routeClassId ?? null;
  const [dmChannelInfo, setDmChannelInfo] = useState<ChannelDto | null>(null);
  // DM 상대 정보 — 헤더 @이름 클릭 시 프로필 팝업용(ChatPanel에 전달).
  const [dmOtherUser, setDmOtherUser] = useState<{ id: string; avatarUrl: string | null } | null>(null);
  const selectedChannel: ChannelDto | null = routeIsDm
    ? dmChannelInfo
    : channels.find((ch) => ch.id === routeChannelId) ?? null;
  const [selectedChannelName, setSelectedChannelName] = useState<string | null>(null);
  const { socket, isConnected } = useSocket();
  // 끊김 배너는 미연결이 2.5s 이상 지속될 때만 — 초기 연결 핸드셰이크·짧은 재연결 블립엔 숨김.
  const sustainedDisconnect = useSustainedDisconnect(!!socket && !isConnected);
  const socketRef = useRef(socket);
  socketRef.current = socket;
  // 슬립→재개 직후 grace 윈도. 이 동안 미연결이면 빨간 끊김 배너 대신 차분한 로딩을 보여준다
  // (정상 재연결을 장애로 오인시키지 않기 위함). grace를 넘겨도 미연결이면 진짜 장애로 폴백.
  const [justResumed, setJustResumed] = useState(false);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const off = onAppResume(() => {
      setJustResumed(true);
      // backoff 대기 우회 — 재개 즉시 재연결 시도(auth 콜백이 fresh 토큰 발급).
      const s = socketRef.current;
      if (s && !s.connected) s.connect();
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = setTimeout(() => setJustResumed(false), 8000);
    });
    return () => { off(); if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current); };
  }, []);
  // 재연결되면 즉시 로딩 해제(grace 타이머보다 우선).
  useEffect(() => { if (isConnected && justResumed) setJustResumed(false); }, [isConnected, justResumed]);
  const bannerState = connectionBannerState({ isConnected, justResumed, sustainedDisconnect });
  const { mentionCounts, hasUnread: hasUnreadByChannel, markAsRead, loaded: unreadLoaded } = useUnreadCounts(selectedChannel?.id ?? null, socket, session?.user?.id ?? null);
  const { getUserStatus } = usePresence(socket, session?.user?.id);
  const {
    notifications: threadNotifications,
    unreadByChannel: threadUnreadByChannel,
    loaded: threadNotifLoaded,
    markRead: markThreadRead,
    markChannelRead: markThreadChannelRead,
  } = useThreadReplyNotifications(socket, session?.user?.id);
  // 두 fetch가 모두 완료되어야 badge 렌더 — 0→N flash 방지.
  const notificationsLoaded = unreadLoaded && threadNotifLoaded;
  const voice = useVoiceChannel(socket);
  const livekit = useLiveKit();

  // T1: 전역 카메라 lifecycle — 채팅 탭에서는 raw stream, 룸 active 시 stop
  useCamera();
  // 자동 카메라 캡쳐 — 매 10분 KST 08:00-19:50 서버 trigger에 응답
  useCameraCapture();
  // 화상(VOICE) 채널을 보는 중이면(프리조인 포함) room-active로 취급 — 프리조인이 카메라를 단독
  // 점유하도록 채팅모드 카메라/PiP를 내린다(이중 self-view·단일카메라 NotReadableError 방지).
  // 단일 LiveKit 컨텍스트 정책 — 강의·화상 채널 동시 참여 차단(카메라/마이크 경합·출석 캡쳐 오귀속·
  // 오디오 중첩 방지). 다른 컨텍스트가 활성이면 확인 후 기존을 떠나고 전환한다. resolveRoomSwitch(lib)로 판정.
  // (핸들러는 아래에서 정의하나 isAnyRoomActive가 isSwitchingRoom을 참조하므로 state는 먼저 선언.)
  const [pendingSwitch, setPendingSwitch] = useState<{ message: string; run: () => Promise<void>; confirmLabel?: string } | null>(null);
  // 전환 중(기존 leave ↔ 새 connect 사이) 양쪽 connection이 잠깐 null이 되는 구간에 isInRoom이 false로
  // 떨어져 채팅모드 카메라가 단일 장치를 재점유(전환 중 경합)하는 것을 막는 플래그.
  const [isSwitchingRoom, setIsSwitchingRoom] = useState(false);
  const isAnyRoomActive = Boolean(livekit.connection || voice.connection) || selectedChannel?.type === 'VOICE' || isSwitchingRoom;
  useEffect(() => {
    useCameraStore.getState().setIsInRoom(isAnyRoomActive);
  }, [isAnyRoomActive]);

  // 전환 run은 기존을 먼저 떠난 뒤(await) 새로 입장 — 장치 해제·서버 참가자 정리를 직렬화(전환 중 경합·유령 참가자 방지).
  const joinVoiceWithGuard = useCallback((channelId: string, classId: string) => {
    if (pendingSwitch) return; // 확인 다이얼로그가 이미 떠 있으면 중복 트리거 무시
    const conflict = resolveRoomSwitch('voice', { lecture: Boolean(livekit.connection), voice: Boolean(voice.connection) });
    if (conflict) {
      setPendingSwitch({ message: conflict.message, run: async () => {
        setIsSwitchingRoom(true);
        try { livekit.disconnect(); await voice.join(channelId, classId); }
        finally { setIsSwitchingRoom(false); }
      } });
      return;
    }
    void voice.join(channelId, classId);
  }, [pendingSwitch, livekit.connection, livekit.disconnect, voice]);
  const connectLectureWithGuard = useCallback((classId: string, mode?: 'auto' | 'publisher' | 'viewer') => {
    if (pendingSwitch) return;
    const conflict = resolveRoomSwitch('lecture', { lecture: Boolean(livekit.connection), voice: Boolean(voice.connection) });
    if (conflict) {
      setPendingSwitch({ message: conflict.message, run: async () => {
        setIsSwitchingRoom(true);
        try { await voice.leave(); await livekit.connect(classId, mode); }
        finally { setIsSwitchingRoom(false); }
      } });
      return;
    }
    void livekit.connect(classId, mode);
  }, [pendingSwitch, livekit.connection, livekit.connect, voice]);
  // 배포(Next buildId 스큐 하드 리로드)·새로고침으로 페이지가 리마운트되면 강의 연결이 사라진다.
  // 탭별 마커로 직전 강의 입장을 기록해두고 리마운트 후 1회 자동 재입장(가드 경유, 출석/프라이버시 보존).
  const rejoinLecture = useCallback((classId: string) => connectLectureWithGuard(classId, 'auto'), [connectLectureWithGuard]);
  useLectureAutoRejoin({
    connection: livekit.connection,
    isConnecting: livekit.isConnecting,
    error: livekit.error,
    lastDisconnectReason: livekit.lastDisconnectReason,
    selectedClassId,
    connectLecture: rejoinLecture,
  });
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchView, setSearchView] = useState<{ query: string } | null>(null);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  // 권한 없는 비공개 채널(URL·채널멘션) 진입 시도 시 안내 다이얼로그.
  const [showForbiddenChannelDialog, setShowForbiddenChannelDialog] = useState(false);
  // 클래스 설정 모달 — 사이드바(ClassDropdown/ProfileFooter)에서 trigger.
  // Sidebar.tsx에서 hoist (Task 10).
  const [isClassSettingsOpen, setIsClassSettingsOpen] = useState(false);
  const [classSettingsInitialTab, setClassSettingsInitialTab] = useState<ClassSettingsTabId | undefined>(undefined);
  const openClassSettings = useCallback(() => setIsClassSettingsOpen(true), []);
  const [targetMessageId, setTargetMessageId] = useState<string | null>(null);
  // 다른 채널 메시지로 점프(알림함·검색)는 채널 전환이 먼저 끝나야 한다. targetMessageId를 즉시
  // 세팅하면 아직 이전 채널인 상태에서 context API를 엉뚱한 채널로 호출 → 404 → "불러올 수 없습니다"
  // 토스트가 뜬다. 스레드 답글(pendingThread)처럼 대상 channelId를 들고 있다가 현재 채널이 일치할
  // 때만 targetMessageId로 승격한다.
  const [pendingTarget, setPendingTarget] = useState<{ channelId: string; messageId: string } | null>(null);
  const [pendingThread, setPendingThread] = useState<{ channelId: string; parentMessageId: string; replyId: string } | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const favoriteMutation = useChannelFavorite(selectedClassId);
  const channelHide = useChannelHide();
  const [detailChannel, setDetailChannel] = useState<ChannelDto | null>(null);
  // 숨김/즐겨찾기 실패를 사용자에게 노출 — 기존엔 hook이 error만 setState하고 무시돼 무반응처럼 보였음.
  useEffect(() => {
    if (channelHide.error) toast(channelHide.error.message || '채널 숨김 처리에 실패했습니다', 'error');
  }, [channelHide.error, toast]);
  useEffect(() => {
    if (favoriteMutation.error) toast(favoriteMutation.error.message || '즐겨찾기 처리에 실패했습니다', 'error');
  }, [favoriteMutation.error, toast]);
  const branding = useClassBranding(selectedClassId);

  // 음성 입장 실패 → 사용자에게 토스트 (joinError는 useVoiceChannel가 set)
  useEffect(() => {
    if (voice.joinError) toast(voice.joinError, 'error');
  }, [voice.joinError, toast]);

  // 브라우저 알림 권한 요청
  useEffect(() => {
    import('@/lib/browser-notification').then((m) => m.requestNotificationPermission());
  }, []);

  // UserPanel 상태 변경 → 소켓 전파
  useEffect(() => {
    function handleStatusChange(e: Event) {
      const detail = (e as CustomEvent).detail;
      // 소켓에서 수신해 반영한 변경(fromSocket)은 되쏘지 않는다 — emit→broadcast→수신 루프 방지.
      if (detail?.fromSocket) return;
      socketRef.current?.emit('user:status:update', detail);
    }
    window.addEventListener('user-status-change', handleStatusChange);
    return () => window.removeEventListener('user-status-change', handleStatusChange);
  }, []);

  // 자동 IDLE 전환 (5분 무활동) — Phase 1 activity tracking spec §5
  // useAutoIdle hook은 lowercase status ('online'|'idle'|'dnd'|'invisible')를 받음.
  // Sidebar.tsx에 이미 userStatus state가 있고 'user-status-change' CustomEvent로 동기화되지만,
  // AppShell에선 별도 state로 hook에 전달.
  const [currentUserStatus, setCurrentUserStatus] = useState<string>('online');
  const currentUserStatusRef = useRef(currentUserStatus);
  currentUserStatusRef.current = currentUserStatus;
  const facePresent = useCameraStore((s) => s.facePresent);

  useEffect(() => {
    function syncStatus(e: Event): void {
      const detail = (e as CustomEvent).detail;
      if (typeof detail?.status === 'string') {
        const s = detail.status.toLowerCase();
        setCurrentUserStatus(s);
        setSelfStatus(s);
      }
    }
    window.addEventListener('user-status-change', syncStatus);
    return () => window.removeEventListener('user-status-change', syncStatus);
  }, []);

  // 초기 status 로드 — /api/v1/users/me 응답에서 status 가져옴 (응답 구조: { data: { status, ... } })
  // 이후엔 아래 소켓 self-presence 구독이 라이브 단일 소스로 정정한다(새로고침 직후 stale OFFLINE 자동 복구).
  useEffect(() => {
    fetch('/api/v1/users/me').then((r) => r.json()).then((data) => {
      if (data?.data?.status) {
        const s = String(data.data.status).toLowerCase();
        setCurrentUserStatus(s);
        setSelfStatus(s);
      }
    }).catch(() => {});
  }, []);

  // 본인 presence 단일 소스 = 라이브 소켓. 서버가 io.emit으로 모든 클라(본인 포함)에 보내는
  // presence:update/presence:initial 중 "자기 자신"을 받아 상태를 정정한다.
  // → 재접속 시 서버의 OFFLINE→ONLINE 복귀가 푸터·팝업·멤버목록에 일관되게 반영됨.
  // user-status-change에 fromSocket을 실어 emit 루프를 막는다.
  useEffect(() => {
    if (!socket) return;
    const selfId = session?.user?.id;
    if (!selfId) return;
    function applyFromSocket(status: string): void {
      const s = status.toLowerCase();
      setCurrentUserStatus(s);
      setSelfStatus(s);
      window.dispatchEvent(new CustomEvent('user-status-change', { detail: { status: status.toUpperCase(), fromSocket: true } }));
    }
    function onUpdate(p: { userId?: string; status?: string }): void {
      if (p?.userId === selfId && typeof p.status === 'string') applyFromSocket(p.status);
    }
    function onInitial(users: { userId?: string; status?: string }[]): void {
      const me = Array.isArray(users) ? users.find((u) => u.userId === selfId) : undefined;
      if (me?.status) applyFromSocket(me.status);
    }
    socket.on('presence:update', onUpdate);
    socket.on('presence:initial', onInitial);
    return () => { socket.off('presence:update', onUpdate); socket.off('presence:initial', onInitial); };
  }, [socket, session?.user?.id]);

  // 재연결 보강 — 서버는 새 소켓을 ONLINE 기본값으로 등록하므로, 정상상태 자리비움(face/활동 idle은
  // "변화"가 없어 재emit되지 않음)이 재연결 시 online으로 되돌아가는 윈도우가 생긴다. connect마다
  // 현재 idle이면 {IDLE, auto}를 재emit해 새 소켓 슬롯을 즉시 정정한다(auto라 수동 override는 안 건드림).
  useEffect(() => {
    if (!socket) return;
    const s = socket;
    function onConnect(): void {
      if (currentUserStatusRef.current === 'idle') {
        s.emit('user:status:update', { status: 'IDLE', auto: true });
      }
    }
    s.on('connect', onConnect);
    return () => { s.off('connect', onConnect); };
  }, [socket]);

  // 자동 상태 변경 공통 경로: CustomEvent 전파(로컬 UI 즉시) + auto 플래그로 소켓 emit.
  // 활동(useAutoIdle)·얼굴(useFacePresence) 공용. DB 영속은 서버(presence-handler)가 멀티 디바이스
  // 집계 후 단독 수행 — 클라가 직접 PATCH하면 기기마다 DB.status를 덮어써 플립/쓰기폭주를 유발하므로 제거.
  const applyAutoStatus = useCallback((next: 'ONLINE' | 'IDLE') => {
    window.dispatchEvent(new CustomEvent('user-status-change', { detail: { status: next, auto: true } }));
  }, []);

  // 카메라 ON + 얼굴 토글 ON(facePresent !== null)이면 얼굴이 presence를 구동 → 활동 기반 정지.
  useAutoIdle({
    currentStatus: currentUserStatus,
    paused: facePresent !== null,
    onIdle: () => applyAutoStatus('IDLE'),
    onActive: () => applyAutoStatus('ONLINE'),
  });

  useFacePresence(currentUserStatus, applyAutoStatus);

  // ref로 최신값 참조 (stale closure 방지용)
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  const routerRef = useRef(router);
  routerRef.current = router;
  const selectedClassIdRef = useRef(selectedClassId);
  selectedClassIdRef.current = selectedClassId;
  const selectedChannelRef = useRef(selectedChannel);
  selectedChannelRef.current = selectedChannel;
  // voice/toast/routeChannelId는 effect deps에서 빼고 ref로 참조 — 매 렌더마다 reference가
  // 변하는 객체를 deps에 두면 effect가 즉시 cleanup되어 fetch가 abort되는 회귀가 생김.
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const routeChannelIdRef = useRef(routeChannelId);
  routeChannelIdRef.current = routeChannelId;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  // 멘션/DM 인앱 토스트(우측 상단) — 탭이 보일 때. 최대 4개 스택.
  const [mentionToasts, setMentionToasts] = useState<MentionToastData[]>([]);
  // 사라짐: 즉시 제거하지 않고 exiting 표시 → fade-out 애니메이션(180ms) 후 제거. (220ms = 여유)
  const beginDismissMentionToast = useCallback((id: string) => {
    setMentionToasts((prev) => prev.map((t) => (t.id === id ? { ...t, exiting: true } : t)));
    setTimeout(() => { setMentionToasts((prev) => prev.filter((t) => t.id !== id)); }, 220);
  }, []);
  const selectMentionToast = useCallback((t: MentionToastData) => {
    // 클릭 시 화면 전환되므로 퇴장 애니메이션 없이 즉시 제거.
    setMentionToasts((prev) => prev.filter((x) => x.id !== t.id));
    router.push(t.url);
  }, [router]);

  useEffect(() => {
    if (!socket) return;
    function handleNotification(payload: {
      userName: string; userId: string; content: string; channelId: string; classId?: string;
      userAvatarUrl?: string | null;
      mentionedUserIds?: string[]; mentionsEveryone?: boolean; isDirectMessage?: boolean;
    }) {
      // 차단한 사용자가 보낸 메시지는 멘션/DM 토스트·알림을 띄우지 않는다 (라이브 필터 일관성).
      if (payload.userId && useBlockStore.getState().blockedUserIds.includes(payload.userId)) {
        window.dispatchEvent(new Event('dm-list-refresh'));
        return;
      }
      // 지금 실제로 캠프파이어를 보고 있는가(창 visible + 포커스). 활성 채널 억제·토스트/OS 분기 공통 기준.
      const isActivelyViewing =
        typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus();
      // 멘션/DM 판정은 서버 권위 신호(isMentionForUser). DnD 제외. 활성 채널은 "보고 있을 때만" 제외(슬랙식).
      const notify = shouldNotifyMention({
        payload,
        currentUserId: sessionRef.current?.user?.id ?? null,
        activeChannelId: selectedChannelRef.current?.id ?? null,
        isDnd: isSelfDnd(),
        isActivelyViewing,
        level: getChannelLevel(payload.channelId),
      });
      if (notify) {
        // 멘션/DM 알림 시 알림음 — 보고 있든(토스트) 아니든(OS 알림) 공통. DND·활성채널 억제는
        // shouldNotifyMention이 이미 처리. 전역 소리 토글만 추가로 확인(중복 방지는 사운드 측 가드).
        if (isSoundEnabled()) playNotificationSound();
        const ch = channelsRef.current.find((c) => c.id === payload.channelId);
        // 메시지의 실제 classId를 권위로 사용 — 다른 클래스 채널 알림이 활성 클래스로 잘못 열리던 버그 방지.
        const { url, isDm } = notificationTarget({
          channelId: payload.channelId,
          classId: payload.classId,
          isDirectMessage: payload.isDirectMessage,
          knownChannel: ch ? { classId: ch.classId, type: ch.type } : null,
          activeClassId: selectedClassIdRef.current,
        });

        // 보고 있는 중(visible+포커스)이면 인앱 토스트, 아니면(최소화·숨김·포커스 아님) OS 알림.
        if (isActivelyViewing) {
          // 보고 있는 중 → 인앱 토스트 (OS 알림은 포커스 시 설계상 억제되므로 이 갭을 메움)
          const id = `${payload.channelId}:${payload.userId}:${Date.now()}`;
          setMentionToasts((prev) => [
            {
              id,
              sender: payload.userName,
              avatarUrl: payload.userAvatarUrl ?? null,
              senderId: payload.userId,
              preview: mentionLinksToPlainText(payload.content).substring(0, 140),
              channelLabel: isDm ? 'DM' : (ch ? `#${ch.name}` : '채널'),
              isDm,
              url,
            },
            ...prev,
          ].slice(0, 4));
          setTimeout(() => { beginDismissMentionToast(id); }, 6000);
        } else if (!isNativeMobile()) {
          // 최소화·숨김·포커스 아님 → OS 알림(슬랙형 우상단 배너).
          // 네이티브 모바일에선 네이티브 푸시가 백그라운드 알림을 담당하므로 건너뜀(중복 방지).
          void import('@/lib/browser-notification').then((m) => {
            // 실제 멘션이 아닌 '전체(ALL)' 구독으로 뜬 알림이면 "멘션했습니다" 대신 일반 제목.
            const mentioned = isMentionForUser(payload, sessionRef.current?.user?.id ?? null);
            const title = (isDm || !mentioned)
              ? `${payload.userName}님의 메시지`
              : `${payload.userName}님이 회원님을 멘션했습니다`;
            m.showBrowserNotification(
              title,
              mentionLinksToPlainText(payload.content).substring(0, 100),
              () => {
                // 데스크톱: 트레이 최소화 상태에서 renderer window.focus()로는 네이티브 창을 못 띄움.
                // requestFocusNavigate가 창을 restore/show/focus하고, 라우팅은 onDesktopNavigate로 되돌아옴.
                if (isDesktop()) {
                  requestFocusNavigate(url);
                } else {
                  window.focus();
                  routerRef.current.push(url);
                }
              },
            );
          });
        }
      }
      // 사이드바 DM 목록 즉시 갱신 — lastMessageAt 반영해 unread 우선 정렬이 즉시 동작
      window.dispatchEvent(new Event('dm-list-refresh'));
    }
    socket.on('chat:message:received', handleNotification);
    return () => { socket.off('chat:message:received', handleNotification); };
  }, [socket, beginDismissMentionToast]);

  // 클래스 설정 변경 실시간 수신 → 브랜딩/채널 목록 갱신
  useEffect(() => {
    if (!socket) return;
    function handleSettingsUpdated(payload?: { classId?: string; cameraCaptureEnabled?: boolean }) {
      // 카메라 캡쳐 토글 즉시 반영 — classes 갱신 시 monitoringEnabled effect가 재실행됨.
      if (payload?.classId && typeof payload.cameraCaptureEnabled === 'boolean') {
        const { classId, cameraCaptureEnabled } = payload;
        setClasses((prev) => prev.map((c) => (c.classId === classId ? { ...c, cameraCaptureEnabled } : c)));
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('campfire:class-branding:refresh'));
        window.dispatchEvent(new CustomEvent('campfire:channels:refetch'));
      }
    }
    socket.on('class:settingsUpdated', handleSettingsUpdated);
    return () => {
      socket.off('class:settingsUpdated', handleSettingsUpdated);
    };
  }, [socket]);

  // 채널 접근 권한 변경 실시간 수신 → 채널 목록 re-fetch
  useEffect(() => {
    if (!socket) return;
    function onAccessChanged() {
      window.dispatchEvent(new Event('campfire:channels:refetch'));
    }
    socket.on('channel:access:changed', onAccessChanged);
    return () => { socket.off('channel:access:changed', onAccessChanged); };
  }, [socket]);

  // 강의 개폐 실시간 수신 → window 이벤트로 브리지(useLectureStatus가 구독해 사이드바 entry 즉시 갱신).
  // 폴링(~40초)만으로는 강의 열려도 한동안 비활성이던 문제 해결.
  useEffect(() => {
    if (!socket) return;
    function onLectureStatus(payload?: { classId?: string; open?: boolean; aiSummaryEnabled?: boolean }) {
      if (!payload?.classId || typeof payload.open !== 'boolean') return;
      window.dispatchEvent(new CustomEvent('campfire:lecture-status', { detail: payload }));
    }
    socket.on('lecture:status', onLectureStatus);
    return () => { socket.off('lecture:status', onLectureStatus); };
  }, [socket]);

  // 전역 키보드 단축키
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Ctrl+K: 검색
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsSearchOpen((v) => !v);
        return;
      }
      // ?: 키보드 단축키 도움말 (입력 필드가 아닐 때만)
      const tag = (e.target as HTMLElement).tagName;
      const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement).isContentEditable;
      if (e.key === '?' && !isEditable && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setIsShortcutsOpen((v) => !v);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  // 채팅 탭이 아니면 검색 결과 화면 해제 — video/captures 전환 시 stale 결과가 남지 않게.
  useEffect(() => {
    if (activeTab !== 'chat' || capturesActive) setSearchView(null);
  }, [activeTab, capturesActive]);

  // `?settings=<tab>` 딥링크 → 클래스 설정 모달 자동 오픈 (선택된 클래스가 있어야 함).
  // 캡처 후 URL에서 query param 제거 — 새로고침해도 다시 안 열림. Sidebar에서 hoist (Task 10).
  // 클래스 설정 모달은 관리자 전용(ProfileFooter 버튼과 동일 게이트) — 그룹멘션 팝업 링크 등으로
  // 권한 없는 사용자가 딥링크로 모달을 여는 것을 차단. 권한 없으면 열지 않고 param만 제거.
  useEffect(() => {
    const tab = searchParams?.get('settings');
    if (!tab || !(TAB_IDS as readonly string[]).includes(tab) || !selectedClassId) return;
    const isAdmin = session?.user?.role === 'ADMIN';
    const cls = classes.find((c) => c.classId === selectedClassId);
    // 비-admin은 enrollment(클래스 목록) 로드 전이면 판정 보류 — param 보존하고 다음 렌더에서 재시도.
    if (!isAdmin && !cls) return;
    if (canEditClassSettings(cls?.role, isAdmin)) {
      setClassSettingsInitialTab(tab as ClassSettingsTabId);
      setIsClassSettingsOpen(true);
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('settings');
    window.history.replaceState({}, '', url.pathname + url.search);
  }, [searchParams, selectedClassId, classes, session?.user?.role]);

  // `?msg=<id>` 딥링크(메시지 링크 복사·외부 진입) → 해당 메시지로 스크롤·하이라이트.
  // in-app 네비(검색/멘션/스레드)는 onNavigate로 targetMessageId를 직접 세팅하지만, 붙여넣어 진입한
  // 링크는 URL 파라미터로만 들어오므로 여기서 소비한다. targetMessageId만 세팅하면 기존 머신
  // (useMessages의 context 로드 + MessageList 스크롤·하이라이트)이 그대로 동작한다.
  // 소비 후 param 제거 — 새로고침/재렌더 시 재발동 방지(state가 값을 유지하므로 안전).
  useEffect(() => {
    const msgId = searchParams?.get(MESSAGE_LINK_PARAM);
    if (msgId) {
      setTargetMessageId(msgId);
      const url = new URL(window.location.href);
      url.searchParams.delete(MESSAGE_LINK_PARAM);
      window.history.replaceState({}, '', url.pathname + url.search);
    }
  }, [searchParams]);

  // 점프 대상(알림함·검색)의 채널이 현재 채널로 전환 완료되면 targetMessageId로 승격 → context 로드가
  // 올바른 채널로 나가 404·토스트가 없다. 전환 중에는 이전 점프의 stale targetMessageId를 비워
  // 캐시된 채널에서 잘못된 대상으로 토스트가 뜨지 않게 한다.
  useEffect(() => {
    if (!pendingTarget) return;
    if (pendingTarget.channelId === (selectedChannel?.id ?? null)) {
      setTargetMessageId(pendingTarget.messageId);
      setPendingTarget(null);
    } else {
      setTargetMessageId(null);
    }
  }, [pendingTarget, selectedChannel?.id]);

  // 접근 불가/존재하지 않는 채널 알림을 클릭하면 selectedChannel이 영영 해소되지 않아 pendingTarget이
  // 잔존 → 이후 채널 전환마다 targetMessageId가 계속 null로 덮여 퍼머링크 점프가 깨진다. 일정 시간 내
  // 해소되지 않으면 포기한다(정상 점프는 1초 내 승격돼 타이머가 발동하지 않음).
  useEffect(() => {
    if (!pendingTarget) return;
    const t = setTimeout(() => setPendingTarget(null), 10000);
    return () => clearTimeout(t);
  }, [pendingTarget]);

  // 총 안읽은 수 — 문서 타이틀과 데스크톱 뱃지가 공유하는 단일 집계값.
  const totalUnreadCount = useMemo(() => {
    let total = 0;
    for (const count of mentionCounts.values()) total += count;
    return total;
  }, [mentionCounts]);

  // 문서 타이틀 — 슬랙식 "채널 - 클래스" + 안읽음 (N). buildDocumentTitle(lib)로 포맷.
  // 클래스명은 실제 이름(classes) 우선, 없으면 브랜딩 텍스트 폴백(브랜딩이 플랫폼명으로 폴백돼
  // "CAMPFIRE" 고정으로 보이던 것 해소). unreadLoaded 전엔 (N) 생략 — 0→N flash 방지.
  useEffect(() => {
    const currentClassName = classes.find((c) => c.classId === selectedClassId)?.className || branding.text || null;
    document.title = buildDocumentTitle({
      className: currentClassName,
      channelName: selectedChannelName,
      channelType: selectedChannel?.type ?? null,
      activeTab,
      unreadCount: totalUnreadCount,
      unreadLoaded,
    });
  }, [classes, selectedClassId, branding.text, selectedChannelName, selectedChannel?.type, activeTab, totalUnreadCount, unreadLoaded]);

  // 데스크톱 셸 연동(가산) — 웹에선 isDesktop()=false라 전부 no-op.
  // 딥링크/알림 클릭 → 라우팅.
  useEffect(() => {
    if (!isDesktop()) return;
    onDesktopNavigate((path) => router.push(path));
  }, [router]);
  // 총 안읽은 수 → 네이티브 뱃지(unreadLoaded 후에만 — 0→N flash 방지).
  useEffect(() => {
    if (!isDesktop()) return;
    if (!unreadLoaded) return;
    pushBadge(totalUnreadCount);
  }, [totalUnreadCount, unreadLoaded]);

  // 앱 영역(로그인 후) 전용 viewport 고정 — html/body를 화면에 고정해 태블릿/모바일 웹 브라우저의
  // 동적 툴바(주소창)와 100dvh 사이 하단 빈 영역을 방지(네이티브의 body 고정을 웹 앱에도 확장).
  // 공개 페이지(랜딩·로그인·약관)는 AppShell 밖이라 스코프에서 빠져 스크롤 그대로 유지. 데스크톱은
  // 툴바가 없어 무영향. (globals.css의 html.is-app-viewport 규칙과 짝.)
  useEffect(() => {
    document.documentElement.classList.add('is-app-viewport');
    return () => { document.documentElement.classList.remove('is-app-viewport'); };
  }, []);

  // 네이티브 모바일 푸시 연동(가산) — 웹/데스크톱에선 isNativeMobile()=false라 no-op.
  // 토큰 등록 + 알림 탭 라우팅.
  useEffect(() => {
    if (!isNativeMobile()) return;
    // 네이티브 WebView 전용 레이아웃 스코프(globals.css의 html.is-native-mobile 규칙).
    // 문서 스크롤 잠금·동적 뷰포트·가로 오버플로 차단 — 브라우저/데스크톱엔 미적용.
    document.documentElement.classList.add('is-native-mobile');
    // 줌 잠금 — iOS는 16px 미만 입력창 포커스 시 자동 확대하고 안 풀려, 레이아웃 뷰포트가
    // 좁아지며 콘텐츠가 화면 너비를 뚫음(가로 스크롤 원인). 앱이라 줌 불필요 → scale 고정.
    // (브라우저/모바일웹은 이 분기 안 타서 핀치줌 a11y 유지.)
    const vp = document.querySelector('meta[name="viewport"]');
    if (vp) vp.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
    void initStatusBar();
    void initBackButton();
    void initMobilePush(
      (token, platform) => {
        void fetch('/api/v1/devices/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, platform }),
        });
      },
      (path) => router.push(path),
    );
  }, [router]);

  // 네이티브 스플래시 숨기기 — 첫 데이터 도착(classes.length > 0) 또는 안전망 4s 후
  // 어느 쪽이든 한 번만 실행. launchAutoHide: false이므로 앱이 직접 신호를 보내야 한다.
  const splashHiddenRef = useRef(false);
  useEffect(() => {
    if (!isNativeMobile() || splashHiddenRef.current) return;
    const doHide = () => {
      if (!splashHiddenRef.current) {
        splashHiddenRef.current = true;
        void hideSplash();
      }
    };
    if (classes.length > 0) {
      // 첫 데이터 도착 → 다음 프레임에 hide (콘텐츠 페인트 후)
      requestAnimationFrame(() => requestAnimationFrame(doHide));
      return;
    }
    // 안전망: 데이터가 늦거나 비어도 4s 후 강제 hide
    const t = setTimeout(doHide, 4000);
    return () => clearTimeout(t);
  }, [classes.length]);

  // 네이티브 Android 백버튼 — 열린 오버레이를 위에서부터 닫는다. 각 오버레이는 열려 있는 동안만
  // 핸들러를 스택에 등록해, 가장 최근에 연 것이 가장 먼저 닫힌다(자연스러운 우선순위).
  // 닫을 게 없으면 mobile-bridge가 앱을 최소화. 웹/데스크톱/iOS에선 pushBackHandler가 no-op 아님이라도
  // 네이티브 리스너 자체가 없어 호출되지 않음 → 동작 영향 없음.
  useEffect(() => {
    if (!isNativeMobile() || !isClassSettingsOpen) return;
    return pushBackHandler(() => { setIsClassSettingsOpen(false); setClassSettingsInitialTab(undefined); return true; });
  }, [isClassSettingsOpen]);
  useEffect(() => {
    if (!isNativeMobile() || !isShortcutsOpen) return;
    return pushBackHandler(() => { setIsShortcutsOpen(false); return true; });
  }, [isShortcutsOpen]);
  useEffect(() => {
    if (!isNativeMobile() || !isSearchOpen) return;
    return pushBackHandler(() => { setIsSearchOpen(false); return true; });
  }, [isSearchOpen]);
  useEffect(() => {
    if (!isNativeMobile() || !searchView) return;
    return pushBackHandler(() => { setSearchView(null); return true; });
  }, [searchView]);
  useEffect(() => {
    if (!isNativeMobile() || !isSidebarOpen) return;
    return pushBackHandler(() => { setIsSidebarOpen(false); return true; });
  }, [isSidebarOpen]);

  // URL·채널멘션으로 권한 없는 비공개 채널 진입 시도 처리 — 403이면 홈으로 이동 + 안내 다이얼로그.
  // canAccessContent=false인 경우 plate가 처리하므로 skip.
  useEffect(() => {
    if (!selectedChannel || !selectedChannel.isPrivate) return;
    if (selectedChannel.canAccessContent === false) return;
    let cancelled = false;
    async function probe() {
      if (!selectedChannel) return;
      const res = await fetch(`/api/v1/channels/${selectedChannel.id}/messages?limit=1`);
      if (cancelled) return;
      if (res.status === 403) {
        // 권한 없는 비공개 채널 — 안내 다이얼로그 표시. 여기서 즉시 router.replace하면 AppShell이
        // 리마운트되며 직후 setState가 유실돼 다이얼로그가 안 떴다(그냥 튕겨내기만 함). 홈 이동은
        // 다이얼로그 '확인' 시 수행한다.
        setShowForbiddenChannelDialog(true);
      }
    }
    void probe();
    return () => { cancelled = true; };
  }, [selectedChannel, router]);

  // 목록에 없는(권한 없는) 비공개 채널을 URL·채널멘션으로 진입한 경우 — 위 effect는 selectedChannel이
  // 잡혀야 동작하지만, 권한 없는 비공개 채널은 채널 목록 API(canManageChannelMeta=false)에서 제외돼
  // selectedChannel이 null이라 못 잡는다. routeChannelId가 있는데 목록에 없으면 직접 probe해 403이면
  // 안내 다이얼로그 표시. (접근 가능 채널은 200이라 무해 — 로딩 중 잠깐 null이어도 안전)
  useEffect(() => {
    if (routeIsDm || !selectedClassId || !routeChannelId) return;
    if (selectedChannel) return; // 목록에 있으면 위 effect가 처리
    let cancelled = false;
    async function probe() {
      const res = await fetch(`/api/v1/channels/${routeChannelId}/messages?limit=1`);
      if (cancelled) return;
      if (res.status === 403) {
        // 즉시 router.replace 금지(AppShell 리마운트로 다이얼로그 유실) — 홈 이동은 '확인' 시.
        setShowForbiddenChannelDialog(true);
      }
    }
    void probe();
    return () => { cancelled = true; };
  }, [routeIsDm, selectedClassId, routeChannelId, selectedChannel, router]);

  // lastActiveClassId 쿠키 기록 — DM 글로벌 redirect 기반
  useEffect(() => {
    if (selectedClassId) writeLastActiveClassIdToCookie(selectedClassId);
  }, [selectedClassId]);

  // campfire:channels:refetch — favorites reorder 이후 채널 목록 갱신
  const refetchSeqRef = useRef(0);
  useEffect(() => {
    const handler = () => {
      const classId = selectedClassIdRef.current;
      if (!classId) return;
      // latest-wins: 연속 액션(숨김/즐겨찾기/reorder)으로 refetch가 겹칠 때 응답이 역순 도착해
      // 오래된 응답이 최신 상태를 덮어쓰지 않도록 seq로 마지막 요청만 반영.
      const seq = ++refetchSeqRef.current;
      fetch(`/api/v1/classes/${classId}/channels`)
        .then((r) => { if (!r.ok) throw new Error('Failed'); return r.json(); })
        .then((json: { data: ChannelDto[] }) => {
          if (seq === refetchSeqRef.current && selectedClassIdRef.current === classId) setChannels(json.data);
        })
        .catch(() => {});
    };
    window.addEventListener('campfire:channels:refetch', handler);
    return () => window.removeEventListener('campfire:channels:refetch', handler);
  }, []); // mount 1회만 — ref로 최신 classId 참조

  // 다른 사용자의 채널 생성/삭제 수신

  useEffect(() => {
    function handleCreated(e: Event) {
      const { classId: cId, channel } = (e as CustomEvent).detail as { classId: string; channel: ChannelDto };
      if (cId === selectedClassIdRef.current && channel) {
        setChannels((prev) => {
          if (prev.some((ch) => ch.id === channel.id)) return prev;
          return [...prev, channel];
        });
      }
    }
    function handleDeleted(e: Event) {
      const { classId: cId, channelId: chId } = (e as CustomEvent).detail as { classId: string; channelId: string };
      if (cId === selectedClassIdRef.current) {
        setChannels((prev) => prev.filter((ch) => ch.id !== chId));
        if (selectedChannelRef.current?.id === chId) {
          // 삭제된 채널이 현재 채널이면 같은 클래스의 첫 채널로 이동.
          // (루트 '/'로 보내면 page.tsx가 가장 먼저 생성된 클래스로 리다이렉트해 다른 클래스로 튕김)
          router.push(`/c/${cId}/chat`);
        }
      }
    }
    window.addEventListener('channel-created', handleCreated);
    window.addEventListener('channel-deleted', handleDeleted);
    return () => {
      window.removeEventListener('channel-created', handleCreated);
      window.removeEventListener('channel-deleted', handleDeleted);
    };
  }, []); // mount 1회만 — ref로 최신값 참조

  // 초기 로딩 — 클래스 목록 + URL의 classId에 해당하는 채널을 가져옴
  const initialLoadedRef = useRef(false);
  // 사이드바 클래스 클릭 시 채널 목록 재조회 가드 — init useEffect에서 첫 클래스 id를 채워두면
  // 동일 클래스 useEffect 재실행에선 fetch가 중복되지 않고, 다른 클래스 클릭 시 fetch가 트리거됨.
  const prevClassIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialLoadedRef.current) return;
    initialLoadedRef.current = true;

    // 클래스 전환 effect가 동시에 실행되어 fetch가 경쟁하는 것을 방지하기 위해
    // routeClassId를 동기적으로 선점 — fetch 완료를 기다리지 않음
    prevClassIdRef.current = routeClassId ?? null;

    // URL에 classId가 있으면 해당 클래스 채널을 init에 위임 — enrollments[0]의 채널이 잠시 보이는 회귀 방지
    const initUrl = routeClassId
      ? `/api/v1/init?classId=${encodeURIComponent(routeClassId)}`
      : '/api/v1/init';
    fetch(initUrl)
      .then((r) => { if (!r.ok) throw new Error('Failed'); return r.json(); })
      .then((json: { data: { classes: EnrollmentDto[]; channels: ChannelDto[]; blockedUserIds?: string[]; channelLevels?: Array<{ channelId: string; level: 'ALL' | 'MENTIONS' | 'NONE' }> } }) => {
        const { classes: cls, channels: chs, blockedUserIds, channelLevels } = json.data;
        setClasses(cls);
        useBlockStore.getState().setBlockedUserIds(blockedUserIds ?? []);
        hydrateLevels(channelLevels ?? []);

        if (chs.length > 0) {
          setChannels(chs);
          // init이 반환한 채널의 classId를 prevClassIdRef에 기록 — 같은 클래스 useEffect 재실행 시 fetch 중복 방지
          prevClassIdRef.current = chs[0]!.classId;

          const voiceIds = chs.filter((c: ChannelDto) => c.type === 'VOICE').map((c: ChannelDto) => c.id);
          if (voiceIds.length > 0) voice.fetchParticipants(voiceIds);

          // 소켓에 채널 룸 join 요청 (autoJoinChannels 대체)
          const allChannelIds = chs.map((c: ChannelDto) => c.id);
          window.dispatchEvent(new CustomEvent('socket-join-channels', { detail: allChannelIds }));
        }

        // DM 채널도 join
        fetch('/api/v1/dm')
          .then((r) => r.ok ? r.json() : null)
          .then((json) => {
            if (json?.data) {
              const dmIds = (json.data as { channelId: string }[]).map((d) => d.channelId);
              window.dispatchEvent(new CustomEvent('socket-join-channels', { detail: dmIds }));
            }
          })
          .catch(() => {});
      })
      .catch(() => { toast('초기 데이터 로드 실패', 'error'); })
      .finally(() => { setBootstrapped(true); setChannelsLoading(false); });
  }, []);

  // 클래스 전환 시 채널 목록 로드. init useEffect가 prevClassIdRef에 첫 클래스 id를 채워두므로
  // 같은 클래스면 skip되고, 다른 클래스 클릭 시에는 새 채널 목록을 fetch.
  // channelFetchNonce는 재시도 버튼용(retryChannelFetch)으로 dep에 포함해 effect를 재트리거.
  // voice/toast/routeChannelId는 매 렌더마다 새 reference라 같이 두면 effect가 cleanup →
  // 진행 중 fetch abort 되는 회귀가 발생하므로 ref로 참조.
  useEffect(() => {
    if (!selectedClassId) return;
    if (prevClassIdRef.current === selectedClassId) return;
    prevClassIdRef.current = selectedClassId;
    setChannelFetchError(false);
    setChannelsLoading(true);

    const controller = new AbortController();
    fetch(`/api/v1/classes/${selectedClassId}/channels`, { signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error('Failed'); return r.json(); })
      .then((json: { data: ChannelDto[] }) => {
        if (controller.signal.aborted) return;
        setChannelFetchError(false);
        setChannelsLoading(false);
        setChannels(json.data);
        if (routeChannelIdRef.current === '_' && json.data.length > 0) {
          routerRef.current.replace(`/c/${selectedClassId}/chat/${json.data[0]!.id}`);
        }
        const voiceIds = json.data.filter((c: ChannelDto) => c.type === 'VOICE').map((c: ChannelDto) => c.id);
        if (voiceIds.length > 0) voiceRef.current.fetchParticipants(voiceIds);

        const channelIds = json.data.map((c: ChannelDto) => c.id);
        window.dispatchEvent(new CustomEvent('socket-join-channels', { detail: channelIds }));
      })
      .catch((e) => {
        if (e instanceof Error && e.name !== 'AbortError') {
          setChannelFetchError(true);
          setChannelsLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedClassId, channelFetchNonce]);

  // 채널 목록 로드 실패 시 재시도 — prevClassIdRef 리셋 + nonce 증가로 fetch effect를 재트리거
  const retryChannelFetch = useCallback(() => {
    prevClassIdRef.current = null;
    setChannelFetchError(false);
    setChannelFetchNonce((n) => n + 1);
  }, []);

  // 음성 채널 목록이 바뀌면(세션 중 신규 생성 등) 폴링 대상 동기화.
  // init·클래스전환 시에만 fetchParticipants를 호출하면, 그 이후 만들어진 음성 채널은
  // voiceChannelIdsRef에 없어 폴링·refetch 대상에서 빠지고 본인조차 사이드바에 안 뜬다.
  // voiceRef로 참조해 deps churn 방지(voice 객체는 매 렌더 새 reference).
  const voiceChannelIdsKey = channels
    .filter((c) => c.type === 'VOICE')
    .map((c) => c.id)
    .sort()
    .join(',');
  useEffect(() => {
    if (!voiceChannelIdsKey) return;
    voiceRef.current.fetchParticipants(voiceChannelIdsKey.split(','));
  }, [voiceChannelIdsKey]);

  // channels 변경 시 알림 레벨 hydrate — shouldNotifyMention의 getChannelLevel 참조를 최신으로 유지.
  useEffect(() => {
    hydrateMutedChannels(channels);
  }, [channels]);

  // selectedChannel 변경 시 channelName 자동 파생
  useEffect(() => {
    if (selectedChannel && !routeIsDm) {
      setSelectedChannelName(selectedChannel.name);
    }
  }, [selectedChannel, routeIsDm]);

  // DM 직접 접속 시 (새로고침/딥링크) 채널 정보 fetch.
  // cancellation 가드: DM 전환 시 setDmChannelInfo(낙관적)가 URL(routeChannelId)보다 먼저 커밋되면
  // 이 effect가 직전 채널을 fetch하게 되는데, 그 응답이 늦게 도착해 옛 채널로 되돌리면 A↔B 플리커가 난다.
  // routeChannelId가 바뀌면(=cleanup) 이전 fetch 결과는 무시한다.
  useEffect(() => {
    if (!routeIsDm || !routeChannelId || dmChannelInfo?.id === routeChannelId) return;
    let cancelled = false;
    const targetChannelId = routeChannelId;

    fetch('/api/v1/dm')
      .then((r) => r.ok ? r.json() : null)
      .then((json) => {
        if (cancelled) return null;
        if (!json?.data) return null;
        const dm = (json.data as { channelId: string; otherUser: { id: string; name: string; avatarUrl?: string | null } }[])
          .find((d) => d.channelId === targetChannelId);
        if (dm) {
          setDmChannelInfo({ id: dm.channelId, classId: '', name: dm.otherUser.name, type: 'DM', createdAt: '', allowManagerBypass: false, canAccessContent: true });
          setSelectedChannelName(dm.otherUser.name);
          return null;
        }
        // 숨겨진 DM이거나 목록에 없는 경우 → 채널 직접 조회
        return fetch(`/api/v1/channels/${targetChannelId}`);
      })
      .then((r) => {
        if (cancelled || !r) return;
        if (!r.ok) {
          setDmChannelInfo({ id: targetChannelId, classId: '', name: '대화를 찾을 수 없습니다', type: 'DM', createdAt: '', allowManagerBypass: false, canAccessContent: false });
          return;
        }
        return r.json();
      })
      .then((json) => {
        if (cancelled || !json?.data) return;
        const ch = json.data as ChannelDto;
        setDmChannelInfo({ id: ch.id, classId: ch.classId ?? '', name: ch.name, type: 'DM', createdAt: ch.createdAt ?? '', allowManagerBypass: false, canAccessContent: true });
        setSelectedChannelName(ch.name);
      })
      .catch(() => {});

    return () => { cancelled = true; };
  }, [routeIsDm, routeChannelId, dmChannelInfo?.id]);

  // DM 상대(헤더 @이름 클릭 프로필 팝업용)는 routeChannelId 기준으로 항상 해소한다.
  // 위 effect는 dmChannelInfo?.id===routeChannelId면 스킵하는데, 사이드바 클릭·DM 생성 경로는
  // route 변경 전에 dmChannelInfo를 낙관적으로 세팅하므로 위 effect가 스킵돼 dmOtherUser가
  // stale(이전 상대 id)로 남는 버그가 있었다. 이 effect는 dmChannelInfo와 무관하게 동작.
  useEffect(() => {
    if (!routeIsDm || !routeChannelId) { setDmOtherUser(null); return; }
    let cancelled = false;
    const targetChannelId = routeChannelId;
    setDmOtherUser(null); // 전환 중 stale 방지
    fetch('/api/v1/dm')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json?.data) return;
        const dm = (json.data as { channelId: string; otherUser: { id: string; avatarUrl?: string | null } }[])
          .find((d) => d.channelId === targetChannelId);
        if (dm) setDmOtherUser({ id: dm.otherUser.id, avatarUrl: dm.otherUser.avatarUrl ?? null });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [routeIsDm, routeChannelId]);

  const handleClassSelect = useCallback((classId: string) => {
    if (classId === selectedClassId) { setIsSidebarOpen(false); return; }
    const doSwitch = () => {
      setSearchView(null);
      // 클래스 전환 시 멘션/검색 점프 타깃 해제 — 잔존 시 다른 클래스 채널에 엉뚱한 메시지 context를
      // 요청하는 교차 채널 누수 트리거가 됨(서버 가드와 별개의 방어심화).
      setTargetMessageId(null);
      // 해당 클래스의 첫 채널로 이동 — 채널 목록은 아직 로드 전이므로 classId만 넘김
      // 채널 목록이 로드되면 첫 채널로 리다이렉트
      router.push(`/c/${classId}/chat`);
      setIsSidebarOpen(false);
    };
    // 강의·화상 채널 입장 중에는 다른 클래스로 이동 시 룸 연결이 끊기므로(단일 LiveKit 컨텍스트)
    // 룸 전환과 동일하게 확인 후 나가고 이동한다. (입장=connection 기준 — 프리조인/랜딩은 막지 않음)
    if (pendingSwitch) return;
    const inLecture = Boolean(livekit.connection);
    const inVoice = Boolean(voice.connection);
    if (inLecture || inVoice) {
      const ctx = inLecture ? '강의' : '화상 채널';
      setPendingSwitch({
        message: `${ctx}에 참여 중입니다. ${ctx}에서 나가고 다른 클래스로 이동할까요?`,
        confirmLabel: '나가고 이동',
        run: async () => {
          setIsSwitchingRoom(true);
          try {
            if (inLecture) livekit.disconnect();
            if (inVoice) await voice.leave();
            doSwitch();
          } finally { setIsSwitchingRoom(false); }
        },
      });
      return;
    }
    doSwitch();
  }, [router, selectedClassId, pendingSwitch, livekit.connection, livekit.disconnect, voice]);

  const handleChannelSelect = useCallback((channel: ChannelDto) => {
    setSearchView(null);
    const cId = channel.classId || selectedClassId;
    router.push(`/c/${cId}/chat/${channel.id}`);
    setTargetMessageId(null);
    setIsSidebarOpen(false);
  }, [router, selectedClassId]);

  const handleDmSelect = useCallback((channelId: string, userName: string) => {
    setSearchView(null);
    setDmChannelInfo({ id: channelId, classId: '', name: userName, type: 'DM', createdAt: '', allowManagerBypass: false, canAccessContent: true });
    setSelectedChannelName(userName);
    if (selectedClassId) {
      router.push(`/c/${selectedClassId}/dm/${channelId}`);
    } else {
      router.push(`/dm/${channelId}`);
    }
    setTargetMessageId(null);
    setIsSidebarOpen(false);
  }, [router, selectedClassId]);

  // DM 생성 후 해당 DM으로 이동 — 채팅·강의 참가자 패널이 공유하는 단일 경로.
  // 생성 응답의 channelId로 이동 + 사이드바 갱신 + 상대 실시간 알림(dm:created).
  const handleNavigateDm = useCallback(async (targetUserId: string) => {
    const res = await fetch('/api/v1/dm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId }),
    });
    if (res.ok) {
      const json = await res.json() as { data: { channelId: string; otherUser: { name: string } } };
      handleDmSelect(json.data.channelId, json.data.otherUser.name);
      window.dispatchEvent(new Event('dm-list-refresh'));
      socketRef.current?.emit('dm:created', { targetUserId, channelId: json.data.channelId });
    }
  }, [handleDmSelect]);

  const creatingRef = useRef(false);
  const handleCreateChannel = useCallback(async (input: {
    name: string;
    type: 'TEXT' | 'ANNOUNCEMENT' | 'VOICE';
    isPrivate: boolean;
    allowManagerBypass: boolean;
    initialMemberIds: string[];
    initialGroupIds: string[];
    categoryId: string | null;
  }) => {
    if (!selectedClassId || creatingRef.current) return;
    creatingRef.current = true;
    try {
      const res = await fetch(`/api/v1/classes/${selectedClassId}/channels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (res.ok) {
        const json = await res.json() as { data: ChannelDto & { skippedMemberIds?: string[] } };
        setChannels((prev) => [...prev, json.data]);
        handleChannelSelect(json.data);
        toast(`#${input.name} 채널이 생성되었습니다`, 'success');
        // 입력 멤버 중 클래스 외 유저는 skip — 사용자에게 알림.
        if (json.data.skippedMemberIds && json.data.skippedMemberIds.length > 0) {
          toast(`${json.data.skippedMemberIds.length}명은 클래스 멤버가 아니라 제외되었습니다`, 'error');
        }
        // 새 채널 소켓 룸 join + 다른 사용자에게 알림
        window.dispatchEvent(new CustomEvent('socket-join-channels', { detail: [json.data.id] }));
        socketRef.current?.emit('channel:created', { classId: selectedClassId, channel: json.data });
      } else {
        const err = await res.json() as { error?: { message?: string } };
        toast(err.error?.message ?? '채널 생성 실패', 'error');
      }
    } finally {
      creatingRef.current = false;
    }
  }, [selectedClassId, handleChannelSelect, toast]);

  const handleDeleteChannel = useCallback(async (channelId: string) => {
    // 삭제 전에 classId 캡처 (channels에서 조회)
    let deletedClassId: string | undefined;
    setChannels((prev) => {
      const ch = prev.find((c) => c.id === channelId);
      deletedClassId = ch?.classId;
      return prev;
    });

    const res = await fetch(`/api/v1/channels/${channelId}`, { method: 'DELETE' });
    if (res.ok) {
      setChannels((prev) => prev.filter((ch) => ch.id !== channelId));
      if (selectedChannel?.id === channelId) {
        // 같은 클래스의 첫 채널로 이동 — '/'는 가장 먼저 생성된 클래스로 튕김.
        router.push(`/c/${deletedClassId ?? selectedClassIdRef.current}/chat`);
      }
      toast('채널이 삭제되었습니다', 'success');
      if (deletedClassId) {
        socketRef.current?.emit('channel:deleted', { classId: deletedClassId, channelId });
      }
    } else {
      const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
      toast(err?.error?.message ?? '채널 삭제 실패', 'error');
    }
  }, [selectedChannel, toast]);

  const handleUpdateChannel = useCallback(async (channelId: string, name: string, description?: string | null) => {
    const body: { name: string; description?: string | null } = { name };
    if (description !== undefined) body.description = description;
    const res = await fetch(`/api/v1/channels/${channelId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const json = await res.json() as { data: ChannelDto };
      setChannels((prev) => prev.map((ch) => ch.id === channelId ? { ...ch, name: json.data.name, description: json.data.description } : ch));
      // channels 배열 업데이트로 selectedChannel이 자동 파생됨
      toast('채널이 수정되었습니다', 'success');
    } else {
      toast('채널 수정 실패', 'error');
    }
  }, [selectedChannel, toast]);

  const handleArchiveToggle = useCallback(async (channelId: string, archive: boolean) => {
    const res = await fetch(`/api/v1/channels/${channelId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isArchived: archive }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
      throw new Error(err?.error?.message ?? (archive ? '채널 비활성화 실패' : '채널 활성화 실패'));
    }
    // 소켓이 channel:deleted/channel:created를 발신해 다른 유저의 사이드바가 갱신됨.
    // 본인 사이드바: 아카이브 시 즉시 제거, 복원 시 refetch로 전체 최신 목록 수신.
    if (archive) {
      setChannels((prev) => prev.filter((ch) => ch.id !== channelId));
      toast('채널이 비활성화되었습니다', 'success');
    } else {
      window.dispatchEvent(new CustomEvent('campfire:channels:refetch'));
      toast('채널이 활성화되었습니다', 'success');
    }
  }, [toast]);

  const handleReorderChannels = useCallback(async (reorderedChannels: ChannelDto[]) => {
    // 실패 시 복구할 스냅샷
    let snapshot: ChannelDto[] | null = null;
    setChannels((prev) => {
      snapshot = prev;
      const updates = new Map(reorderedChannels.map((c) => [c.id, c]));
      return prev.map((c) => updates.get(c.id) ?? c);
    });

    const results = await Promise.all(
      reorderedChannels.map(async (ch) => {
        const payload: { position?: number; categoryId?: string | null } = {};
        if (typeof ch.position === 'number') payload.position = ch.position;
        if (ch.categoryId !== undefined) payload.categoryId = ch.categoryId;
        const res = await fetch(`/api/v1/channels/${ch.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        return res.ok;
      }),
    );

    if (results.some((ok) => !ok)) {
      if (snapshot) setChannels(snapshot);
      toast('채널 순서 저장 실패', 'error');
    }
  }, [toast]);

  // 현재 클래스에서의 역할
  const currentClassRole = useMemo(() => classes.find((c) => c.classId === selectedClassId)?.role, [classes, selectedClassId]);
  // 모니터 클립 열람 권한 — ADMIN 또는 현재 클래스 MANAGER(과거 클립은 자동캡쳐 OFF여도 열람 가능).
  const canViewMonitorClips = session?.user?.role === 'ADMIN' || isManagementRole(currentClassRole);
  // 요청(캡쳐) 권한 — 위 권한 AND 클래스의 카메라 자동 캡쳐 ON(설정 연동). 서버도 동일 게이트.
  const canRequestMonitorClip =
    canViewMonitorClips &&
    classes.find((c) => c.classId === selectedClassId)?.cameraCaptureEnabled === true;

  // 카메라 OFF 알림 모달은 수강생(STUDENT)에게만 — 강사·보조강사·매니저·멘토·ADMIN 제외. camera store에 반영
  useEffect(() => {
    useCameraStore.getState().setViewerIsStudent(isCameraNudgeTarget(currentClassRole));
  }, [currentClassRole]);

  useEffect(() => {
    const flag = classes.find((c) => c.classId === selectedClassId)?.cameraCaptureEnabled;
    // 명시적으로 true(클래스 로드 완료 + 캡쳐 활성)일 때만 ON. 로드 전(undefined)·비활성(false)은 OFF.
    // cameraCaptureEnabled는 Prisma Boolean(non-null)이라 로드 후 항상 확정값 → undefined는 '로딩 중'뿐.
    // 기본 ON으로 두면 캡쳐 비활성 클래스에서 로드 전 카메라가 잠깐 켜졌다 꺼지는 플래시가 생긴다.
    useCameraStore.getState().setMonitoringEnabled(flag === true);
  }, [classes, selectedClassId]);

  // SearchModal용 채널 목록 메모이제이션
  const searchableChannels = useMemo(() =>
    channels.filter((c) => c.type !== 'DM' && c.type !== 'VOICE').map((c) => ({ id: c.id, name: c.name, classId: c.classId })),
    [channels],
  );
  const userRole = session?.user?.role === 'ADMIN' ? 'ADMIN' : currentClassRole;
  const isModerator = userRole === 'ADMIN' || isLectureModerator(userRole);
  const { startTutorial } = useTutorial({ isModerator });

  // 내 활동 허브의 임베드 ChatPanel에 채널 권한 정보를 전달하기 위한 resolver.
  // channels 배열(ChannelDto)에서 type/isPrivate/canAccessContent를 lookup.
  const resolveChannelMeta = useCallback((id: string) => {
    const ch = channels.find((c) => c.id === id);
    return ch ? { channelType: ch.type, isPrivate: ch.isPrivate ?? false, canAccessContent: ch.canAccessContent ?? true } : undefined;
  }, [channels]);

  // 텍스트 채널·화상 채널(우측 패널) 양쪽에서 동일 props로 ChatPanel을 렌더 — prop 중복 방지.
  // channel이 null이면(채널 클릭 직후 selectedChannel 해소 전 짧은 윈도우) placeholder 깜빡임 방지용 빈 ChatPanel.
  const renderChatPanel = (channel: ChannelDto | null) => (
    <ChatPanel
      loading={channelsLoading && !channel && !routeIsDm}
      channelId={channel?.id ?? null}
      channelName={selectedChannelName}
      channelDescription={channel?.description}
      channelType={channel?.type}
      dmOtherUserId={routeIsDm ? dmOtherUser?.id : undefined}
      dmOtherUserAvatarUrl={routeIsDm ? dmOtherUser?.avatarUrl : undefined}
      classId={selectedClassId}
      classRole={currentClassRole}
      onOpenSidebar={() => { hapticLight(); setIsSidebarOpen(true); }}
      isPrivateChannel={channel?.isPrivate ?? false}
      canAccessContent={channel?.canAccessContent ?? true}
      socket={socket}
      getUserStatus={getUserStatus}
      isFavorited={channel?.isFavorited ?? false}
      onToggleFavorite={() => {
        if (channel) favoriteMutation.mutate(channel.id);
      }}
      onOpenChannelDetail={() => { if (channel) setDetailChannel(channel); }}
      onMarkAsRead={markAsRead}
      onSearchOpen={() => setIsSearchOpen(true)}
      onMentionNavigate={({ channelId: chId, messageId: msgId, parentMessageId: parentMsgId, classId, isDirectMessage }) => {
        const ch = channels.find((c) => c.id === chId);
        // 메시지의 실제 classId를 권위로 사용 — 다른 클래스 알림이 활성 클래스로 잘못 열리던 버그 방지(토스트와 동일).
        const { url } = notificationTarget({
          channelId: chId,
          classId,
          isDirectMessage,
          knownChannel: ch ? { classId: ch.classId, type: ch.type } : null,
          activeClassId: selectedClassId,
        });
        router.push(url);
        if (parentMsgId) {
          // 스레드 답글: 스레드 패널을 열고 해당 답글로 스크롤
          setPendingThread({ channelId: chId, parentMessageId: parentMsgId, replyId: msgId });
        } else {
          // 일반 메시지: 채널 전환 완료 후 해당 메시지로 스크롤(즉시 세팅 시 이전 채널로 context 오발사).
          setPendingTarget({ channelId: chId, messageId: msgId });
        }
      }}
      targetMessageId={targetMessageId}
      openThreadRequest={pendingThread && pendingThread.channelId === (channel?.id ?? null) ? { parentId: pendingThread.parentMessageId, replyId: pendingThread.replyId } : null}
      onThreadRequestConsumed={() => setPendingThread(null)}
      threadNotifications={threadNotifications}
      onMarkThreadRead={markThreadRead}
      onNavigateDm={handleNavigateDm}
      showVoiceControlSlot={voice.activeChannelId != null && voice.activeChannelId === channel?.id}
      compactActions={channel?.type === 'VOICE'}
      resolveChannelMeta={resolveChannelMeta}
      headerBanner={channel && channel.type === 'VOICE' ? (
        <VoiceMobileBar
          channelName={selectedChannelName ?? channel.name}
          connected={Boolean(voice.connection && voice.activeChannelId === channel.id)}
          isConnecting={voice.isConnecting}
          joinError={voice.joinError}
          onJoin={() => joinVoiceWithGuard(channel.id, channel.classId)}
        />
      ) : undefined}
    />
  );

  return (
    <MonitorClipProvider classId={selectedClassId} canRequest={canRequestMonitorClip} canView={canViewMonitorClips} getUserStatus={getUserStatus}>
    <div className="flex h-[calc(100dvh_-_var(--titlebar-h))] mt-[var(--titlebar-h)] pt-[env(safe-area-inset-top)] overflow-hidden bg-canvas text-foreground-strong">
      {/* 좌엣지 스와이프로 사이드바 열기(모바일) — 드로어 닫혀 있을 때만 활성 */}
      {!isSidebarOpen && <EdgeSwipeOpener onOpen={() => setIsSidebarOpen(true)} />}
      <SidebarShell
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        top={
          <div className="flex items-stretch">
            <Logo image={branding.logoImage} className={branding.text} loaded={branding.loaded} />
            <div className="min-w-0 flex-1">
              <ClassDropdown
                classes={classes.map((c) => ({
                  classId: c.classId,
                  className: c.className,
                  role: c.role,
                }))}
                currentClassId={selectedClassId}
                onSelectClass={handleClassSelect}
                loading={!bootstrapped && classes.length === 0}
              />
            </div>
            <ClassHomeButton url={branding.homepageUrl} loaded={branding.loaded} />
          </div>
        }
        bottom={
          <ProfileFooter
            selectedClassId={selectedClassId}
            enrollmentRole={currentClassRole}
            onOpenClassSettings={openClassSettings}
            onReplayTutorial={startTutorial}
          />
        }
      >
        <ActiveSidebar
          chatProps={{
            selectedClassId,
            channels,
            selectedChannelId: selectedChannel?.id ?? null,
            unreadCounts: mentionCounts,
            hasUnreadByChannel,
            threadReplyUnreadByChannel: threadUnreadByChannel,
            notificationsLoaded,
            userRole,
            onChannelSelect: (ch) => { void markThreadChannelRead(ch.id); handleChannelSelect(ch); },
            onDmSelect: handleDmSelect,
            onCreateChannel: handleCreateChannel,
            onUpdateChannel: handleUpdateChannel,
            onDeleteChannel: handleDeleteChannel,
            onToggleFavoriteChannel: (id) => favoriteMutation.mutate(id),
            onHideChannel: (id) => channelHide.hide(id),
            onUnhideChannel: (id) => channelHide.unhide(id),
            onReorderChannels: handleReorderChannels,
            onVoiceLeave: voice.leave,
            voiceActiveChannelId: voice.activeChannelId,
            voiceIsConnecting: voice.isConnecting,
            voiceParticipants: voice.participants,
            voiceParticipantStates: voice.participantStates,
            getUserStatus,
            channelFetchError,
            onRetryChannelFetch: retryChannelFetch,
            loading: channelsLoading && channels.length === 0,
          }}
        /></SidebarShell>

      <div className="flex flex-1 flex-col min-w-0">
        {/* 데스크톱 자동업데이트 — 다운로드 완료 시 "지금 재시작하여 설치" 배너(웹·미지원 셸에선 미표시) */}
        <DesktopUpdateBanner />
        {/* 모바일 헤더 — ChatPanel이 실제로 보일 때(채널 선택됨)만 숨김. ChatPanel이 1단 헤더(햄버거 포함)를
            직접 렌더하기 때문. 단 search 결과뷰·채널 미선택 placeholder·video·captures 탭에서는 ChatPanel이
            없으므로 AppShell 헤더(=햄버거)를 유지해야 한다(미유지 시 사이드바 못 엶 — 회귀). */}
        <div className={`flex items-center gap-2 border-b border-border-strong bg-surface-panel px-3 py-2 dark:shadow-[0_1px_3px_rgba(0,0,0,0.2)] md:hidden${activeTab === 'chat' && !capturesActive && !searchView && !(selectedClassId && !selectedChannel && (params.channelId === '_' || params.channelId === undefined)) ? ' hidden' : ''}`}>
          <button onClick={() => { hapticLight(); setIsSidebarOpen(true); }} className="rounded-lg p-2.5 text-muted-foreground hover:bg-hover hover:text-foreground-strong" aria-label="메뉴 열기">
            <Menu size={20} />
          </button>
          <span className="flex-1 truncate text-sm font-medium text-hover-foreground">
            {selectedChannelName
              ? selectedChannel?.type === 'DM'
                ? `@ ${selectedChannelName}`
                : `# ${selectedChannelName}`
              : branding.loaded ? branding.text : ''}
          </span>
          <button onClick={() => setIsSearchOpen(true)} className="rounded-lg p-2.5 text-muted-foreground hover:bg-hover hover:text-foreground-strong" aria-label="검색">
            <Search size={18} />
          </button>
        </div>

        {/* 연결 상태 표시. 슬립→재개 직후 재연결 중엔 차분한 로딩('연결 중…'),
            grace를 넘긴 지속 미연결(진짜 장애)에만 빨간 끊김 배너. (connection-banner-state.ts) */}
        {bannerState === 'loading' && (
          <div className="flex items-center justify-center gap-2 bg-hover/80 px-4 py-1.5 text-xs text-hover-foreground animate-fade-in">
            <svg className="h-3 w-3 animate-spin" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
              <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
            </svg>
            연결 중…
          </div>
        )}
        {bannerState === 'disconnected' && (
          <div className="flex items-center justify-center gap-2 bg-red-900/60 px-4 py-1.5 text-xs text-red-200 animate-fade-in">
            <svg className="h-3 w-3 animate-spin" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
              <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
            </svg>
            서버와 연결이 끊어졌습니다. 재연결 중...
          </div>
        )}

        {/* 채팅/영상 메인 + 음성 패널 — md↑에선 가로 배치(음성 우측), 미만에선 세로(음성 하단) */}
        <div className="flex flex-1 flex-col overflow-hidden min-h-0 md:flex-row">
        <main id="main-content" className="relative flex flex-1 flex-col overflow-hidden min-w-0" role="main">
          <>
          <div className="min-h-0 flex-1">
          <div className={activeTab === 'chat' && !capturesActive ? 'h-full' : 'hidden'}>
            {/* 채널 클릭 → router.push 사이의 짧은 윈도우에서 placeholder가 깜빡이는 회귀 방지.
                - 클래스만 클릭 (URL `/_`): params.channelId === '_' → placeholder 표시 (데일리팝업/타이틀/설명)
                - 채널 클릭 직후 (URL `/{channelId}`): params.channelId === channelId, selectedChannel은 잠깐 null → ChatPanel 렌더 (placeholder 깜빡임 막음)
                - URL channelId 없음 (params.channelId === undefined): placeholder 표시 */}
            {searchView ? (
              <SearchResultsView
                query={searchView.query}
                classId={selectedClassId}
                channels={searchableChannels}
                onNavigate={({ channelId, messageId, parentMessageId, classId, isDirectMessage }) => {
                  const ch = channels.find((c) => c.id === channelId);
                  // 결과의 실제 classId·채널 type을 권위로 사용 — 다른 클래스/DM 결과가 활성 클래스로 잘못 열리던 문제 방지(알림과 동일).
                  const { url } = notificationTarget({
                    channelId,
                    classId,
                    isDirectMessage,
                    knownChannel: ch ? { classId: ch.classId, type: ch.type } : null,
                    activeClassId: selectedClassId,
                  });
                  router.push(url);
                  // 데스크톱: 스레드 답글이면 본 채팅을 루트로 점프 + 우측 스레드 패널 열기. 모바일: 스레드 풀스크린만.
                  const isDesktop = typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches;
                  const nav = resolveSearchResultNavigation({ channelId, messageId, parentMessageId, isDesktop });
                  // 채널 전환 완료 후 승격 — 다른 채널 결과 클릭 시 이전 채널로 context 오발사 방지(둘 다 channelId 게이트).
                  if (nav.thread) setPendingThread(nav.thread);
                  if (nav.target) setPendingTarget(nav.target);
                  setSearchView(null);
                }}
                onClose={() => setSearchView(null)}
              />
            ) : selectedClassId && !selectedChannel && (params.channelId === '_' || params.channelId === undefined) ? (
              <ClassEmptyPlaceholder
                classId={selectedClassId}
                className={classes.find((c) => c.classId === selectedClassId)?.className}
                classDescription={classes.find((c) => c.classId === selectedClassId)?.description}
                channelCount={channels.filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE').length}
                canManage={session?.user?.role === 'ADMIN' || isManagementRole(currentClassRole)}
                onCreateChannel={() => window.dispatchEvent(new Event('open-create-channel-modal'))}
              />
            ) : selectedChannel?.type === 'VOICE' ? (
              <VoiceChannelView
                main={
                  voice.connection && voice.activeChannelId === selectedChannel.id ? (
                    // 화상 무대(카메라 그리드)는 다크 유지(영상·아바타 대비). 하단 컨트롤바 영역은
                    // 라이트 모드에서 라이트로(강의 하단바와 동일 결). 다크는 dark:로 현재값(zinc-900) 박제.
                    <div className="flex h-full flex-col">
                      <div id="vc-grid-slot" className="min-h-0 flex-1 bg-zinc-900" />
                      <div id="vc-controls-slot-main" className="flex shrink-0 justify-center border-t border-border-strong bg-surface p-2 empty:hidden dark:bg-zinc-900" />
                    </div>
                  ) : (
                    <VoicePrejoinPanel
                      channelName={selectedChannelName ?? selectedChannel.name}
                      isConnecting={voice.isConnecting}
                      error={voice.joinError}
                      onJoin={() => joinVoiceWithGuard(selectedChannel.id, selectedChannel.classId)}
                    />
                  )
                }
                chat={renderChatPanel(selectedChannel)}
                connected={Boolean(voice.connection && voice.activeChannelId === selectedChannel.id)}
              />
            ) : (
              renderChatPanel(selectedChannel)
            )}
          </div>
          {/* VideoPanel은 항상 마운트 — 내부에서 mode(full/pip)를 전환 */}
          <div className={activeTab === 'video' ? 'h-full' : 'h-0 overflow-hidden'}>
            <VideoPanel
              classId={selectedClassId}
              channelName={branding.text || '강의'}
              connection={livekit.connection}
              isConnecting={livekit.isConnecting}
              error={livekit.error}
              lastDisconnectReason={livekit.lastDisconnectReason}
              isActiveTab={activeTab === 'video'}
              socket={socket}
              currentUserId={session?.user?.id ?? ''}
              currentClassRole={currentClassRole}
              isAdmin={session?.user?.role === 'ADMIN'}
              onConnect={connectLectureWithGuard}
              onDisconnect={livekit.disconnect}
              onSwitchToVideoTab={() => { if (selectedClassId) router.push(`/c/${selectedClassId}/video`); }}
              onNavigateDm={handleNavigateDm}
              onMarkAsRead={markAsRead}
            />
          </div>
          {capturesActive && selectedClassId && (
            <div className="h-full">
              <ClassMonitoringView classId={selectedClassId} />
            </div>
          )}
          </div>
          </>
        </main>

        {/* LiveKit 연결 영구 호스트 — 화면엔 안 보이고 그리드/컨트롤은 portal로 배치. 채널 전환에도 연결 유지(디스코드형). */}
        {voice.connection && (
          <div className="hidden">
            <VoiceRoom
              key={voice.connection.roomName}
              token={voice.connection.token}
              serverUrl={voice.connection.livekitUrl}
              onLeave={voice.leave}
              showRecording={isLectureModerator(currentClassRole) || session?.user?.role === 'ADMIN'}
              classId={selectedClassId ?? undefined}
              captureClassId={voice.activeChannelClassId ?? undefined}
              showPip={Boolean(voice.connection && voice.activeChannelId && selectedChannel?.id !== voice.activeChannelId)}
              onPipMaximize={() => router.push(`/c/${voice.activeChannelClassId}/chat/${voice.activeChannelId}`)}
              onPipLeave={voice.leave}
              channelName={voice.connection.channelName}
            />
          </div>
        )}
        {pendingSwitch && (
          <ConfirmDialog
            message={pendingSwitch.message}
            confirmLabel={pendingSwitch.confirmLabel ?? '나가고 참여'}
            onConfirm={() => { void pendingSwitch.run(); setPendingSwitch(null); }}
            onCancel={() => setPendingSwitch(null)}
          />
        )}
        </div>

        {/* T2: 본인 카메라 PiP — 채팅 탭에서만 노출. 강의(video) 탭은 랜딩(룸 진입 전)에서도
            숨긴다(랜딩은 isInRoom=false라 PiP가 떠버리던 문제). 미마운트라 강의 중 facePresence
            경쟁 writer도 제거됨. */}
        {activeTab !== 'video' && <CameraPiP />}
      </div>

      <SearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        onSearch={(q) => {
          setSearchView({ query: q });
          setIsSearchOpen(false);
        }}
      />
      <KeyboardShortcutsModal isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />
      {detailChannel && (() => {
        // 모달이 열린 채로 즐겨찾기 토글 시 라벨이 즉시 갱신되도록, 스냅샷이 아니라
        // channels(refetch로 갱신됨)에서 최신 상태를 도출한다.
        const live = channels.find((c) => c.id === detailChannel.id) ?? detailChannel;
        return (
        <ChannelSettingsModal
          isOpen
          channelId={live.id}
          channelName={live.name}
          channelDescription={live.description}
          channelType={live.type}
          isPrivate={live.isPrivate ?? false}
          canEdit={session?.user?.role === 'ADMIN' || isManagementRole(currentClassRole)}
          isFavorited={live.isFavorited ?? false}
          isHidden={live.isHidden ?? false}
          isArchived={live.isArchived ?? false}
          onToggleFavorite={() => favoriteMutation.mutate(live.id)}
          onHide={() => { channelHide.hide(live.id); setDetailChannel(null); }}
          onUnhide={() => { channelHide.unhide(live.id); setDetailChannel(null); }}
          onArchiveToggle={(session?.user?.role === 'ADMIN' || isManagementRole(currentClassRole)) ? handleArchiveToggle : undefined}
          onClose={() => setDetailChannel(null)}
          onUpdate={(id, name, desc) => { handleUpdateChannel(id, name, desc); setDetailChannel(null); }}
          onDelete={(id) => { handleDeleteChannel(id); setDetailChannel(null); }}
        />
        );
      })()}
      {/* 클래스 설정 모달 — Sidebar에서 hoist (Task 10). */}
      {isClassSettingsOpen && selectedClassId && (
        <ClassSettingsModal
          classId={selectedClassId}
          initialTab={classSettingsInitialTab}
          viewerRole={currentClassRole}
          isAdmin={session?.user?.role === 'ADMIN'}
          onClose={() => { setIsClassSettingsOpen(false); setClassSettingsInitialTab(undefined); }}
        />
      )}
      <DailyPopupViewer classId={selectedClassId} />
      <CameraPromptModal />
      {showForbiddenChannelDialog && (
        <AlertDialog
          title="이 채널은 열람할 수 없어요."
          message="이 채널을 열람하려면, 담당 매니저님께 요청해주세요."
          onConfirm={() => { setShowForbiddenChannelDialog(false); router.replace('/c'); }}
        />
      )}
      <MentionToastStack toasts={mentionToasts} onSelect={selectMentionToast} onDismiss={beginDismissMentionToast} />
    </div>
    </MonitorClipProvider>
  );
}
