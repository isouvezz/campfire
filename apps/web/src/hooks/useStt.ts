/**
 * useStt — STT 슬롯 요청 → Daglo WS 직결 → PCM 송신 → 장애 시 재시도.
 *
 * docs/stt-pipeline.md § 5.4, § 6, § 7 참조.
 *
 * 동작 흐름:
 *   1. POST /api/v1/stt/session 으로 wsUrl + sessionToken 획득
 *   2. AudioContext + AudioWorklet 'pcm-encoder' 셋업
 *   3. Daglo WS connect → config 메시지 송신 → PCM 청크 송신
 *   4. ws.onclose 감지 → ring buffer(30s) 유지하면서 재시도 (exponential backoff)
 *   5. unmount 또는 stop() 호출 시 EOF 송신 + cleanup
 *
 * Phase 1 PoC 범위:
 *   - 슬롯 요청 + WS 연결 + PCM 송신 (정상 흐름)
 *   - 재연결 + ring buffer
 *   - 페일오버 (previousDagloId)
 *   - Phase 2: Socket.io 'stt:failover-needed' 수신 시 강제 재할당, circuit breaker
 */
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type SttStatus =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'reconnecting'
  | 'paused'
  | 'failed';

interface UseSttArgs {
  /** LiveKit 룸 이름. `class-{id}` / `class-{id}-lounge` / `voice-{id}` */
  roomName: string;
  /** STT 송신할 본인 마이크 MediaStreamTrack — LiveKit publish 트랙을 그대로 받음 */
  micTrack: MediaStreamTrack | null;
  /** 사용자 표시명 (Daglo config의 user_name). */
  userName: string;
  /** 본인 LiveKit participant identity (Daglo config의 participant_id). */
  participantId: string;
  /** 강사 여부 (Daglo config의 is_moderator). */
  isModerator?: boolean;
  /** 활성화 여부. false면 idle 상태 유지. */
  enabled: boolean;
}

interface SessionResponse {
  data: {
    wsUrl: string;
    sessionToken: string;
    dagloId: string;
    segmentSeq: number;
    expiresAt: number;
    roomKind: string;
    slotKey: string;
  };
}

interface SessionErrorResponse {
  error: { code: string; message: string };
}

const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000, 60_000, 120_000, 300_000] as const;
function retryDelayAt(index: number): number {
  const i = Math.max(0, Math.min(index, RETRY_DELAYS_MS.length - 1));
  return RETRY_DELAYS_MS[i] ?? 300_000;
}
const RING_BUFFER_MAX_MS = 30_000;
// ★ 클라이언트는 native(48kHz) raw PCM을 보내고, Daglo(vosk)가 16kHz로 변환한다.
//   16kHz로 미리 다운샘플해 보내면 vosk가 resample을 스킵 → Daglo가 gRPC RST_STREAM으로
//   스트림을 거부(전사 0건). 운영 30+ 서버가 48kHz raw를 보내는 검증된 경로와 일치시킨다.
//   docs/stt-multi-speaker.md 참조.
const STT_SAMPLE_RATE = 48_000;
const BYTES_PER_SAMPLE = 2;

/**
 * 슬롯 요청 HTTP 상태가 재시도 무의미한 terminal 거부인지.
 * 403 = 권한/플래그 거부(학생 녹화 비활성 등) → 재시도해도 동일 결과라 즉시 종료해야 한다.
 * (그 외 503/네트워크 등은 일시 장애일 수 있어 backoff 재시도 대상)
 */
export function isTerminalSlotStatus(status: number): boolean {
  return status === 403;
}

/** 슬롯 요청 실패 에러 — terminal이면 useStt 재시도 루프를 멈춘다. */
class SttSlotError extends Error {
  readonly terminal: boolean;
  constructor(message: string, terminal: boolean) {
    super(message);
    this.name = 'SttSlotError';
    this.terminal = terminal;
  }
}

export function useStt(args: UseSttArgs): {
  status: SttStatus;
  lastError: string | null;
  retryCount: number;
  stop: () => void;
} {
  const [status, setStatus] = useState<SttStatus>('idle');
  const [lastError, setLastError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const ringBufferRef = useRef<ArrayBuffer[]>([]);
  const ringBufferBytesRef = useRef<number>(0);
  const previousDagloIdRef = useRef<string | null>(null);
  const stoppedRef = useRef<boolean>(false);

  const stop = useCallback(() => {
    stoppedRef.current = true;
    abortRef.current?.abort();
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ eof: 1 }));
      } catch {
        /* ignore */
      }
      ws.close(1000, 'client stop');
    }
    wsRef.current = null;
    workletRef.current?.disconnect();
    sourceNodeRef.current?.disconnect();
    void audioCtxRef.current?.close().catch(() => {});
    workletRef.current = null;
    sourceNodeRef.current = null;
    audioCtxRef.current = null;
    ringBufferRef.current = [];
    ringBufferBytesRef.current = 0;
    setStatus('idle');
  }, []);

  // args 객체 자체는 deps에 넣지 않는다 — 매 render마다 부모가 새 객체로 전달하면
  // effect가 무한 재실행되며 cleanup → setup 레이스가 발생.
  //   이전 setupAudioPipeline의 `await addModule()`이 resolve 되기 전 cleanup이
  //   audioCtx.close()를 호출하면, 곧이어 `new AudioWorkletNode(audioCtx, ...)`가
  //   "No execution context available"로 실패한다.
  // 따라서 primitive 값만 deps에 두고, 나머지 args field는 매 turn의 최신 값을
  // ref로 참조해 run()에 전달한다.
  const argsRef = useRef(args);
  argsRef.current = args;

  useEffect(() => {
    if (!args.enabled || !args.micTrack) {
      stoppedRef.current = false;
      return;
    }
    if (typeof window === 'undefined') return;

    stoppedRef.current = false;
    const abort = new AbortController();
    abortRef.current = abort;

    void run({
      argsRef,
      abort,
      setStatus,
      setLastError,
      setRetryCount,
      wsRef,
      audioCtxRef,
      workletRef,
      sourceNodeRef,
      ringBufferRef,
      ringBufferBytesRef,
      previousDagloIdRef,
      stoppedRef,
    });

    return () => {
      stop();
    };
    // primitive deps만 — micTrack reference 변경 시(켜기/끄기)만 재시작.
    // userName/isModerator 변경은 무시 (세션 도중 바뀌지 않음).
  }, [args.enabled, args.micTrack, args.roomName, args.participantId, stop]);

  return { status, lastError, retryCount, stop };
}

interface RunCtx {
  argsRef: React.MutableRefObject<UseSttArgs>;
  abort: AbortController;
  setStatus: (s: SttStatus) => void;
  setLastError: (s: string | null) => void;
  setRetryCount: (n: number) => void;
  wsRef: React.MutableRefObject<WebSocket | null>;
  audioCtxRef: React.MutableRefObject<AudioContext | null>;
  workletRef: React.MutableRefObject<AudioWorkletNode | null>;
  sourceNodeRef: React.MutableRefObject<MediaStreamAudioSourceNode | null>;
  ringBufferRef: React.MutableRefObject<ArrayBuffer[]>;
  ringBufferBytesRef: React.MutableRefObject<number>;
  previousDagloIdRef: React.MutableRefObject<string | null>;
  stoppedRef: React.MutableRefObject<boolean>;
}

async function run(ctx: RunCtx): Promise<void> {
  if (!ctx.argsRef.current.micTrack) return;

  // 1. AudioContext + Worklet 한 번만 셋업
  try {
    await setupAudioPipeline(ctx);
  } catch (err) {
    if (ctx.abort.signal.aborted || ctx.stoppedRef.current) return;
    ctx.setStatus('failed');
    ctx.setLastError(err instanceof Error ? err.message : 'Audio pipeline setup failed');
    return;
  }

  let attempt = 0;
  while (!ctx.abort.signal.aborted && !ctx.stoppedRef.current) {
    try {
      ctx.setStatus(attempt === 0 ? 'requesting' : 'reconnecting');
      const session = await requestSlot({
        roomName: ctx.argsRef.current.roomName,
        isFailover: attempt > 0,
        // ★ previousDagloId는 failover(재시도)일 때만 보낸다. 정상 (재)연결에 보내면
        //   서버가 그 daglo를 candidates에서 제외하는데, 풀이 1대면 후보가 0이 되어
        //   POOL_FULL(503)로 거부된다. mute→unmute 재연결이 안 되던 근본 원인.
        previousDagloId: attempt > 0 ? ctx.previousDagloIdRef.current : null,
        signal: ctx.abort.signal,
      });

      ctx.setRetryCount(attempt);
      ctx.previousDagloIdRef.current = session.data.dagloId;
      await openWebSocket(ctx, session.data);

      // 정상 연결됐다 끊긴 경우만 여기 도달 (재연결 진행)
      attempt += 1;
      const delay = retryDelayAt(attempt - 1);
      ctx.setStatus('reconnecting');
      await sleep(delay, ctx.abort.signal);
    } catch (err) {
      // 권한/플래그 거부(403) — 재시도해도 동일하게 거부되므로 즉시 종료(backoff 폭주 방지).
      // 학생 녹화 비활성(recordStudents=false) 상태에서 학생 클라가 슬롯 요청 시 여기로 떨어진다.
      if (err instanceof SttSlotError && err.terminal) {
        ctx.stoppedRef.current = true;
        ctx.setLastError(err.message);
        ctx.setStatus('failed');
        return;
      }
      attempt += 1;
      ctx.setLastError(err instanceof Error ? err.message : String(err));
      const delay = retryDelayAt(attempt - 1);
      ctx.setStatus('paused');
      try {
        await sleep(delay, ctx.abort.signal);
      } catch {
        return;
      }
    }
  }
}

async function setupAudioPipeline(ctx: RunCtx): Promise<void> {
  // 48kHz를 우선 요청 (vosk 검증 경로 = 48k → 16k 변환). 미지원 환경이면 브라우저가
  // native rate를 쓰며, 실제 rate는 audioCtx.sampleRate로 읽어 config에 그대로 전달한다.
  const audioCtx = new AudioContext({ sampleRate: STT_SAMPLE_RATE });
  ctx.audioCtxRef.current = audioCtx;
  await audioCtx.audioWorklet.addModule('/worklets/pcm-encoder.js');

  // addModule이 비동기인 사이에 cleanup이 audioCtx.close()를 호출했을 수 있다.
  // 이 상태에서 AudioWorkletNode를 만들면 Chrome이 "No execution context available"
  // 에러를 던진다. abort/stop 체크로 조기 반환.
  if (
    ctx.abort.signal.aborted ||
    ctx.stoppedRef.current ||
    audioCtx.state === 'closed'
  ) {
    return;
  }

  const micTrack = ctx.argsRef.current.micTrack;
  if (!micTrack) return;
  const stream = new MediaStream([micTrack]);
  const source = audioCtx.createMediaStreamSource(stream);
  ctx.sourceNodeRef.current = source;

  // 다운샘플하지 않으므로 processorOptions 불필요 — worklet은 native rate PCM을 그대로 출력.
  const worklet = new AudioWorkletNode(audioCtx, 'pcm-encoder');
  ctx.workletRef.current = worklet;

  worklet.port.onmessage = (ev: MessageEvent<ArrayBuffer>) => {
    const ws = ctx.wsRef.current;
    const chunk = ev.data;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(chunk);
    } else {
      // 끊긴 상태 — ring buffer에 누적
      pushRingBuffer(ctx, chunk);
    }
  };

  source.connect(worklet);
  // worklet 출력은 destination에 연결하지 않음 (스피커로 나가면 안 됨)
}

function pushRingBuffer(ctx: RunCtx, chunk: ArrayBuffer): void {
  ctx.ringBufferRef.current.push(chunk);
  ctx.ringBufferBytesRef.current += chunk.byteLength;
  const maxBytes = (STT_SAMPLE_RATE * (RING_BUFFER_MAX_MS / 1000)) * BYTES_PER_SAMPLE;
  while (ctx.ringBufferBytesRef.current > maxBytes && ctx.ringBufferRef.current.length > 0) {
    const dropped = ctx.ringBufferRef.current.shift();
    if (dropped) ctx.ringBufferBytesRef.current -= dropped.byteLength;
  }
}

function flushRingBuffer(ctx: RunCtx, ws: WebSocket): void {
  while (ctx.ringBufferRef.current.length > 0) {
    const chunk = ctx.ringBufferRef.current.shift();
    if (chunk && ws.readyState === WebSocket.OPEN) {
      ws.send(chunk);
    }
  }
  ctx.ringBufferBytesRef.current = 0;
}

async function requestSlot(opts: {
  roomName: string;
  isFailover: boolean;
  previousDagloId: string | null;
  signal: AbortSignal;
}): Promise<SessionResponse> {
  const res = await fetch('/api/v1/stt/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      roomName: opts.roomName,
      isFailover: opts.isFailover,
      previousDagloId: opts.previousDagloId,
    }),
    signal: opts.signal,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as SessionErrorResponse;
    const code = body.error?.code ?? 'UNKNOWN';
    const message = body.error?.message ?? `HTTP ${res.status}`;
    throw new SttSlotError(`[${code}] ${message}`, isTerminalSlotStatus(res.status));
  }
  return (await res.json()) as SessionResponse;
}

async function openWebSocket(ctx: RunCtx, session: SessionResponse['data']): Promise<void> {
  return new Promise((resolve, reject) => {
    let connected = false;
    const ws = new WebSocket(session.wsUrl);
    ws.binaryType = 'arraybuffer';
    ctx.wsRef.current = ws;

    ws.onopen = () => {
      connected = true;
      ctx.setStatus('recording');
      // Vosk-호환 config 메시지 (text frame).
      // ★ 반드시 { config: {...} } 로 중첩 — 서버(daglo_vosk_server.py)는 `if "config" in data`로만
      //   파싱한다. top-level로 보내면 config 파싱이 스킵돼 sample_rate=None → 첫 청크에서
      //   int(None) 크래시(전사 0건). docs/stt-multi-speaker.md §1·§4.5.
      //   segment_seq/session_token은 vosk가 사용하지 않으므로 제외(슬롯/토큰 검증은 Campfire 백엔드 담당).
      ws.send(
        JSON.stringify({
          config: {
            room_id: session.slotKey,
            participant_id: ctx.argsRef.current.participantId,
            user_name: ctx.argsRef.current.userName,
            language: 'ko-KR',
            // 실제 AudioContext rate(보통 48000)를 그대로 전달 → vosk가 이 값으로 16kHz 변환.
            // 클라가 다운샘플하지 않으므로 PCM 바이트의 실제 rate와 일치해야 한다.
            sample_rate: ctx.audioCtxRef.current?.sampleRate ?? STT_SAMPLE_RATE,
            is_moderator: ctx.argsRef.current.isModerator === true,
          },
        }),
      );
      // 재연결이면 ring buffer flush
      flushRingBuffer(ctx, ws);
    };

    ws.onerror = (ev) => {
      if (!connected) {
        reject(new Error('WS connection failed'));
      }
      console.warn('[useStt] ws error', ev);
    };

    ws.onclose = (ev) => {
      ctx.wsRef.current = null;
      if (ctx.stoppedRef.current) {
        resolve();
        return;
      }
      if (!connected) {
        reject(new Error(`WS closed before open: ${ev.code} ${ev.reason}`));
        return;
      }
      // 정상 운영 중 끊김 — 재시도 루프에 흐름 반환
      ctx.setStatus('reconnecting');
      resolve();
    };

    ctx.abort.signal.addEventListener('abort', () => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close(1000, 'aborted');
        } catch {
          /* ignore */
        }
      }
    });
  });
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('aborted'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    });
  });
}
