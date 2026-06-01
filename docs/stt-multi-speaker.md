# STT 멀티-스피커 구조 재설계 (작업 참조 문서)

> 작성일: 2026-06-01
> 범위: 동일 코스(room_id)에서 강사·학생·공유화면 음성을 **화자 구분이 가능한 형태로** STT(Daglo/Vosk)에 전송·저장.
> 관련 문서: [stt-pipeline.md](./stt-pipeline.md) (기존 파이프라인 골격), [CONSTITUTION.md](../CONSTITUTION.md)
> 외부 레포: `glob-daglo-vosk` (Daglo Vosk-style WebSocket 서버, `app/daglo_vosk_server.py`)
>
> **이 문서의 목적**: 작업 중 구조 방향을 잃지 않도록 "검증된 사실 + 목표 구조 + 작업 순서"를 한곳에 고정한다.
> 코드를 만지기 전 이 문서의 §1(치명 버그)과 §4(config 계약)를 반드시 먼저 읽을 것.
>
> **코드 라인 참조 기준점**: `main @ 8f256b2d` (2026-06-01 재검증). 이후 드리프트 가능 → 수정 전 해당 라인 재확인 권장.

---

## 0. 한 줄 요약

현재 STT는 **강사조차 동작한 적이 없다.** 클라이언트가 Daglo WS config를 **top-level**로 보내는데
서버는 `{"config": {...}}` **중첩**을 기대해서, config 파싱이 통째로 스킵되고 `sample_rate=None`으로
첫 오디오 청크에서 크래시한다. → **클라이언트 config 전송 구조부터 고친 뒤(step 0)** 멀티-스피커를 올린다.

---

## 1. 🔴 치명 버그 — config envelope 불일치 (최우선 수정)

> ✅ **구현 완료** (브랜치 `feat/stt-multi-speaker`, 2026-06-01): `useStt.ts`가 `{config:{...}}` 중첩으로 전송하도록 수정됨. 아래는 원인 기록(회귀 방지용).

### 증상 (운영 로그 2026-05-27, 강사 `김강사` 세션)
```
WARNING - Unknown JSON message type: {'room_id': 'cls-backend-5', 'participant_id': 'usr-bulk-ins-bk5', ...}
ERROR   - Error in request generator: int() argument must be a string, a bytes-like object or a real number, not 'NoneType'
=== SENDING EOF TO DAGLO ===
=== DAGLO RESPONSE HANDLER ENDED (Total responses: 0) ===
```
→ 말을 했는지 여부와 무관하게 **전사 결과 0개**. 화자/코스 attribution도 전혀 안 붙음.

### 근본 원인 (양쪽 코드로 교차 확인)

클라이언트 — `apps/web/src/hooks/useStt.ts:323-334` (현재, **잘못됨**):
```js
ws.send(JSON.stringify({
  room_id: session.slotKey,
  participant_id: ...,
  user_name: ...,
  language: 'ko-KR',
  sample_rate: TARGET_SAMPLE_RATE,
  is_moderator: ...,
  segment_seq: ...,
  session_token: ...,
}));   // ← 전부 top-level
```

vosk 서버 — `glob-daglo-vosk/app/daglo_vosk_server.py`:
| 라인 | 동작 |
|---|---|
| `:352` | `if "config" in data:` → **False** → config 파싱 블록 전체 스킵 |
| `:364-366` | `sample_rate`는 **`config` 안에서만** 읽음 (`if "sample_rate" in config`) |
| `:389-445` | `room_id/participant_id/user_name/is_moderator`도 **`config` 안에서만** 읽음 |
| `:595-602` | top-level 키들은 `connection_info["data_<key>"]`로 저장 (접두사 `data_` → 실제 사용 키 아님) |
| `:605` | → `Unknown JSON message type` 경고 |
| `:276` | `connection_info["sample_rate"]` 초기값 = **`None`** (그대로 유지됨) |
| `:755` | `source_rate = connection_info.get("sample_rate", 48000)` → 키 존재 + 값 None → **None 반환** (기본값 미적용) |
| `:757` | `self.resample_audio(audio_data, int(source_rate), 16000)` → `int(None)` → **크래시** |

`segment_seq`, `session_token`은 서버가 **읽지 않는다**(무시). 신경 쓸 필요 없음.

### 수정 (step 0)
클라이언트가 config 필드를 **`config` 키로 감싸서** 전송:
```js
ws.send(JSON.stringify({
  config: {
    room_id: session.slotKey,
    participant_id: ctx.argsRef.current.participantId,
    user_name: ctx.argsRef.current.userName,
    language: 'ko-KR',
    sample_rate: TARGET_SAMPLE_RATE,   // 16000 — None 크래시 방지의 핵심
    is_moderator: ctx.argsRef.current.isModerator === true,
  },
}));
```
> 이 한 가지로 ① Unknown 경고 ② NoneType 크래시 ③ 화자/코스 미적용 — 세 증상이 동시에 해소된다.
> 수정 후 vosk 로그에 `Configuration updated: {...}` + `Room ID: cls-...` + `Is Moderator: true`가 찍히는지로 검증.

---

## 2. 검증된 사실 — vosk 저장 구조 (`glob-daglo-vosk`)

화자 구분은 **전적으로 vosk 서버가 처리**한다. Campfire DB 스키마 변경 불필요.

- **파일 경로**: `{CONVERSATION_SAVE_PATH}/{course_id}/json/{yyyy-mm}/{yyyy-mm-dd}_{course_id}.json`
  - `course_id` = `room_id`에서 UUID suffix 제거한 값 (예: `cls-backend-5`)
  - **하루 1개 파일**, 같은 room_id의 모든 화자가 **이 한 파일에 누적**(append 후 전체 덮어쓰기)
- **JSON 구조**:
  - `session_info.participants{}` — 화자별로 key 분리 (`user_name` 또는 `participant_id` 기준), `is_moderator`/`message_count`/`first_message_at` 포함
  - `messages[]` — 시간순 배열, 각 메시지에 `user_name`/`participant_id`/`is_moderator`/`content` 태그
- **화자 식별 우선순위** (`:527-552`): `participant_id` → 없으면 `user_name`(모더레이터면 `mod_` 접두, 아니면 `user_`)
- **동시 연결**: 같은 room_id에 **여러 WS 동시 연결 지원**. 저장은 단일 백그라운드 워커 큐(`conversation_worker`)가 순차 처리 → **race 없음**, 한 파일에 머지.
- **저장 주기**: 실시간(STT final마다 즉시 큐잉). segment 단위 배치 없음.

### 2.1 영속화는 서버 데몬이 단방향으로 완결 (Notion: "라이브룸 Jigasi 서버 설정 가이드")
- vosk 서버는 Jigasi 서버(`liveroom-jigasi01`, OCI)에서 `docker-compose -f daglo-vosk-server.yml`로 구동.
- STT 결과 → 로컬 `/root/docker-jitsi-meet-stable-10184/conversations/{room_name}/...` 저장.
- **systemd 타이머 데몬**이 **5분마다** S3로 sync:
  - `stt-uploader-s3.timer`(`OnUnitActiveSec=5min`) → `stt-uploader-s3.service` → `upload-stt-s3.sh`
  - 업로드 경로: `s3://prod-likelion-liveroom-storage/stt/{room_name}/`
  - 로컬 파일은 24h(`PRUNE_AGE_SEC=86400`) 후 자동 정리.
- 매일 08:17 KST crontab으로 vosk 컨테이너 재시작(메모리 누수 방지, Jigasi 08:15 재시작 2분 후).

> **핵심: 파이프라인은 완전 단방향이다. Campfire로 되돌려주는(callback) 경로가 설계상 없다.**
> 서버 데몬이 conversations → S3 영속화까지 끝낸다. Campfire의 `/api/v1/stt/upload-complete` + `SttSegment` 집계는
> **이 흐름에 불필요**(별도/추후 집계용으로만 존재). 멀티-스피커 저장은 vosk JSON + S3 데몬으로 완결.

> 함의: **Campfire가 할 일은 WS config에 올바른 `room_id`(=코스) + `participant_id` + `is_moderator` + `user_name`을 실어 보내는 것뿐.**
> 동일 코스 = 동일 `room_id`(=slotKey=classId) → 자동으로 한 파일에 화자별 머지 → S3에 코스별 폴더로 적재.
> 그러므로 `room_id`는 **코스 단위 안정 식별자**여야 한다(현재 `slotKey=classId` → OK, S3 `stt/{classId}/`로 매핑).

---

## 3. 검증된 사실 — Campfire 현재 구조

| 영역 | 파일:라인 | 사실 |
|---|---|---|
| 강사 전용 빗장 | `VideoRoom.tsx:1756` | `enabled={!!showRecording && lectureMode === 'publisher'}` — **여기 한 줄이 "강사만"의 정체** |
| showRecording | `VideoPanel.tsx:100` | `isInstructor && connection.recordingEnabled` |
| recordingEnabled | `VideoPanel.tsx:12` | `connection` 객체에 포함 → **학생도 받음** (클래스 단위 신호) |
| 역할 | `VideoPanel.tsx:33` | `isInstructor = isManagementRole(currentClassRole)` |
| 마이크-온 게이팅 | `useStt.ts:126,157` | `!args.micTrack`이면 idle, deps가 `micTrack` → 트랙 생기면 연결/없어지면 `stop()` cleanup. **단 mute 시 트랙은 살아있음**(아래 §4 게이팅 필요) |
| is_moderator | `SttBridge.tsx:50` | `true` **하드코딩** (역할 무관 → 수정 대상) |
| 슬롯 할당 | `stt-pool.ts` | classId 키 + Lua SISMEMBER **멱등** → 학생 N명 붙어도 슬롯 1개, sticky로 같은 Daglo |
| 룸 접근 | `session/route.ts:87` `checkRoomAccess` | enrollment만 확인, **역할 무관** → 학생도 슬롯 통과 |
| 설정 플래그 | `system-settings.ts` | `isSttEnabled():158`, `getSttAllowedRoomKinds():177`(기본 `["video"]`), `isSttRecordStudents():195`(기본 **false**), `isSttRequireConsent():205` |

---

## 4. 목표 구조 (분산형 + mute 게이팅 + 역할 태깅)

**원칙**: 클라이언트 사이드부터. Prisma/마이그레이션 변경 없음. LiveKit 토큰 라우트(Review Gate Tier1) 미접촉.

### 4.1 마이크 ON일 때만 소켓 연결 (사용자 핵심 요구)
- `SttBridge.tsx`: `micTrack`을 **`micPub && !micPub.isMuted`일 때만** 전달.
  - mute → 트랙 null → `useStt` cleanup(`stop()`)으로 WS + AudioContext 닫힘
  - unmute → 트랙 등장 → 재연결
  - **입장만으론 마이크 off** → 연결 0 → 메모리 부하 없음
- mute/unmute 시 재렌더 필요 → LiveKit `TrackMuted`/`TrackUnmuted` 이벤트 또는 mute 인디케이터 훅 구독.
- 강사도 동일 적용(음소거 중 무음 송신 안 함) → 일관성.

### 4.2 강사 전용 빗장 해제 + 역할 태깅
- SttBridge를 **모든 참가자**에 마운트. 활성 조건을 `recordingEnabled`(클래스 단위)로.
- `isInstructor`를 prop으로 내려 `isModerator`에 **실제 값** 전달 (하드코딩 제거).
- `participant_id = localParticipant.identity`, `user_name = name` 그대로 → vosk가 화자 분리.

### 4.3 학생 게이팅 = 플래그 only (보안 권위는 백엔드)
- **동의는 강의 전 오프라인 동의서로 수령** → 앱 내 동의 모달 불필요. (`requireConsent` 플래그는 이번 범위에서 건드리지 않음)
- `session/route.ts`: `checkRoomAccess`가 enrollment **role까지** 반환하도록 확장.
  요청자가 강사가 아니고 `isSttRecordStudents() === false`면 **403 FORBIDDEN**. → 플래그가 단일 권위.
- `useStt.ts`: 슬롯 요청이 **403이면 재시도 중단(terminal stop)** → 플래그 off일 때 학생 클라가 백오프 폭주 안 함.

### 4.4 공유화면 오디오 (강사)
- `Track.Source.ScreenShareAudio` 트랙을 **두 번째 `useStt`**로 전송.
- `participant_id = '{identity}__screen'`, `user_name = '{name} (화면공유)'`, `is_moderator = true`, 공유+오디오 존재 시에만.
- → vosk에서 별도 화자로 분리 저장.

### 4.5 config 계약 (클라이언트 ↔ vosk 인터페이스 — 고정)
```jsonc
// 텍스트 프레임 1회 (WS open 직후)
{
  "config": {
    "room_id": "<slotKey = classId>",     // 동일 코스 = 동일 값 = 한 JSON 파일
    "participant_id": "<LiveKit identity>",// 화자 식별 1순위
    "user_name": "<표시명>",               // 화자 식별 2순위 / 표시
    "language": "ko-KR",
    "sample_rate": 16000,                   // ★ 누락 시 서버 int(None) 크래시
    "is_moderator": true | false            // 강사 여부
  }
}
// 이후 바이너리 프레임: PCM16LE 16kHz 청크
// 종료: {"eof": 1}
```
> `segment_seq`/`session_token`은 서버 미사용 — config에서 빼도 무방(현 슬롯/토큰 검증은 Campfire 백엔드 `/api/v1/stt/session`에서만 의미).

---

## 5. 작업 순서 (client-first, 작은 PR 단위)

> CONSTITUTION 3.1: 기능 단위 50~300줄, 리팩토링과 기능 분리.

- [ ] **step 0 — config envelope 수정** (`useStt.ts`): `{config:{...}}` 중첩 + `sample_rate:16000` 보장.
      → **이것만으로 현행 강사 STT가 처음으로 동작.** 단독 PR로 먼저 머지 권장.
      검증: vosk 로그 `Configuration updated` + `Room ID` + Daglo 응답 수신.
- [ ] **step 1 — mute 게이팅** (`SttBridge.tsx` + 순수함수는 `_lib`로 추출해 테스트): unmute→연결 / mute→해제.
- [ ] **step 2 — 빗장 해제 + 역할 태깅** (`VideoPanel.tsx`, `VideoRoom.tsx`, `SttBridge.tsx`): 전원 마운트, `isModerator` 실제값.
- [ ] **step 3 — 백엔드 학생 게이트** (`session/route.ts` role 반환 + recordStudents 403, `useStt.ts` 403 terminal-stop).
- [ ] **step 4 — 공유화면 오디오** (`SttBridge`): 두 번째 useStt, `__screen` 화자. (분리 PR 가능)
- [ ] **테스트**: ① `useStt` 403 terminal-stop ② mute 게이팅 순수함수 ③ 세션 라우트 role-gate.

### 검증 명령 (CONSTITUTION 3.4 / DoD)
`pnpm typecheck` · `pnpm lint` · `pnpm test` · 로컬 Docker Compose 동작 확인.

---

## 6. Review Gate / 제약 점검

- 변경 범위: `apps/web` 컴포넌트 + `apps/web/src/app/api/v1/stt/**` + `useStt`. → **Tier1 아님**(auth core·LiveKit 토큰 라우트·livekit/**·파괴적 마이그레이션 미접촉).
- `session/route.ts` role-gate는 개인정보 민감 → 단, **오프라인 동의서 + `recordStudents` 플래그**로 통제(오너 확인 완료 2026-06-01).
- 스키마/마이그레이션 변경 **없음**(화자 분리는 vosk JSON이 담당).

---

## 7. 미해결 / 추후

- **(해결됨) Campfire callback**: 서버 데몬(systemd 5분 → S3)이 영속화를 단방향으로 완결하므로 callback 불필요. §2.1 참조.
  Campfire의 `upload-complete`/`SttSegment` 경로는 이 흐름에 미사용 — 추후 별도 집계가 필요해질 때만 재검토.
- `room_id` 안정성: Campfire `slotKey=classId`가 S3 `stt/{classId}/` 폴더가 됨. classId가 코스 생애주기 내내 안정적인지(재생성 없음) 확인. UUID suffix 제거 규칙과의 정합도 점검.
- 한 room_id 대량 동시 화자(예: 전체 동시 발화) 시 vosk 부하 — 실측 필요. 현실 시나리오(강사 위주 + 학생 2~3)에선 무관.
- `recordStudents`를 운영에서 true로 켤 때의 운영 절차(동의서 보관·범위 고지) 문서화.
</content>
</invoke>
