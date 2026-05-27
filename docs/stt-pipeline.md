# STT 파이프라인 설계 문서

> **목적**: Campfire 강의실/라운지/음성채널에서 발생하는 음성을 자동으로 텍스트(JSON)로 변환해 OCI Object Storage에 보관하고, 추후 요약노트의 입력으로 사용한다.
>
> **이 문서의 역할**: STT 파이프라인의 모든 설계 결정과 진행 단계를 누구든 이 한 문서만 읽고도 설명할 수 있게 하는 living document. 결정이 바뀌면 § 13 변경 이력에 기록한다.
>
> **상태**: Draft v1 (2026-05-22)
> **작성자**: AI Agent (Claude) + 재헌
> **관련 외부 자산**: [glob-daglo-vosk](https://github.com/) (별도 레포), Notion 페이지 `12. STT 서버 구성 파이프라인`

---

# Part A. 회의 어젠다 — 기술 결정 사항

> 회의에서 합의가 필요한 **기술 결정**만 정리. 합의되면 § 13 변경 이력에 박제.
> 기술 디테일·시퀀스·스키마는 § 1 이하 참조.

## A1. 채택한 아키텍처 (3줄)

- **데이터 플레인**: 브라우저 → Daglo 도커 직결 (Campfire 백엔드 미경유, PCM16/16kHz over WS)
- **컨트롤 플레인**: Campfire Next.js API 안에 흡수 (별도 호스트 없음). Redis 슬롯 매핑
- **풀 구조**: Daglo 도커 N대, 인스턴스당 3슬롯. 페일오버는 클라이언트가 API 재호출로 다른 도커 재할당

## A2. 채택 근거 (기술)

| 결정 | 근거 |
|---|---|
| Daglo 그대로 재활용 | `glob-daglo-vosk`는 Vosk WS 프로토콜 + JSON 출력 + S3/OCI 업로드까지 자족적. 입력만 맞춰주면 black box로 사용 가능 |
| 미디어 중계서버 안 만듦 | LiveKit이 Track Subscribe 일급 지원. Jigasi 같은 SIP 브릿지 필요 없음. 백엔드는 음성 트래픽 0 바이트 |
| 컨트롤은 백엔드 내부 | 별도 프로세스 띄울 만큼의 책임 없음 (슬롯 분배·헬스체크·머지). 기존 Next.js API에 엔드포인트 4~5개 추가 수준 |
| 화자 식별은 participant_id | LiveKit이 이미 트랙별 분리. Daglo 자동 diarization은 한 스트림에 여러 화자일 때만 의미. 우리는 해당 없음 |
| 페일오버 = 클라이언트 주도 | 클라가 ws.onclose 감지 → API 재호출 → 새 도커. 서버 헬스체크는 보조. 무한 backoff (1s→5min) |
| 세그먼트 머지는 백엔드 | 페일오버로 part 여러 개 생기면 Campfire가 timestamp 정렬+dedup. Daglo는 part 단위 업로드만 |

## A3. 검토했으나 채택 안 한 대안 (기술적 이유)

| 대안 | 비채택 사유 |
|---|---|
| LiveKit Agent 봇 (서버사이드 트랙 구독) | 새 Python 서비스 운영 부담. 라이브 자막 안 만들 거라 서버사이드 트랙 구독 이점 없음 |
| 녹화 끝난 MP4 배치 STT | RoomComposite egress는 트랙 믹스 상태 → 화자 분리 정확도 ↓. 결과는 강의 종료 후. 라이브 누적 불가 |
| Whisper 셀프호스팅 | GPU 필요. 한국어 품질이 Daglo 대비 우위라는 근거 없음. 운영 부담 큼 |
| Jigasi 환경 유지 | Campfire 이관 결정의 일부로 Jigasi 제거 중 |

## A4. 합의 필요한 기술 결정 (회의 토픽)

1. **AudioWorklet으로 LiveKit publish 트랙 동시 캡쳐 가능?**
   - 같은 `MediaStreamTrack`을 publish + PCM 다운샘플 가능한지 PoC 필요
   - 안 되면 별도 `getUserMedia` 트랙 (배터리/권한 영향)
   - → Phase 1 첫 작업으로 검증
2. **페일오버 시 음성 손실 정책**
   - A안: 30초 ring buffer만 유지, 그 이상 silently drop (단순·메모리 안전)
   - B안: IndexedDB 누적 저장 후 재연결 시 일괄 송신 (손실 최소, 부하 폭증)
   - C안: 별도 MediaRecorder 로컬 녹음 → 사후 배치 STT (손실 0, 복잡)
   - → 현재 A안 제안. 이견 확인 필요
3. **슬롯 할당 알고리즘**
   - sticky affinity 우선 (이어쓰기) + 그 다음 여유 슬롯 최대
   - Lua atomic로 race 방지
   - → 이견 있나
4. **인스턴스 증설 절차** (§ 11.4)
   - docker-compose 추가 → nginx reload → env 갱신 → Campfire 재배포 → /stt/health 확인
   - API key 추가 발급 없음 (인스턴스 간 공유 OK)
   - → 절차 누락 있는지 확인
5. **`/healthz`와 `segment_seq`를 위해 Daglo 코드 패치**
   - 외부 레포 `glob-daglo-vosk`에 최소 패치 PR 필요
   - 패치 책임자·일정 합의

## A5. 외부 의존 / 미해결 기술 리스크

- **Daglo 인스턴스당 3슬롯 제약의 정확한 원인 미확인**: 실측 1키로 동시 20+ 동작 OK. 인스턴스 내부 처리 한도일 가능성. 운영 중 fail-fast 잦으면 Daglo 측 문의.
- **Daglo Vosk 프로토콜에 커스텀 필드(`segment_seq`) 허용 여부**: config 메시지 확장 가능한지 검증 필요. 안 되면 URL 쿼리스트링 또는 별도 헤더로 회피.
- **LiveKit `room_finished` webhook과 클라이언트 EOF 동시성**: 어느 쪽이 먼저 와도 멱등하게 처리.
- **WS 핸드셰이크 인증**: `sessionToken`을 Nginx에서 검증할지, Daglo가 직접 검증할지. Daglo 패치 범위에 영향.

## A6. 되돌리기 / Kill Switch

- `STT_ENABLED=false` env 또는 `system_settings.stt.enabled=false` → 전체 즉시 OFF
- `system_settings.stt.allowedRoomKinds`로 룸 종류별 부분 OFF
- 기존 LiveKit·녹화·웹/채팅 코드 경로 영향 0

---

## 1. 한 줄 요약

브라우저가 음성을 **Daglo 도커 풀에 직결**해서 보내면, Daglo가 텍스트 JSON으로 변환해 **OCI에 업로드**한다. Campfire 백엔드는 **얇은 컨트롤 레이어**로 도커 슬롯 분배·페일오버·세그먼트 머지만 담당하며, **별도 미디어 중계서버는 만들지 않는다**.

---

## 2. 핵심 결정 요약 (Decision Snapshot)

| # | 결정 | 이유 |
|---|---|---|
| D1 | **데이터 플레인**(음성)은 브라우저 ↔ Daglo 도커 직결 | Campfire 백엔드를 음성 트래픽으로 더럽히지 않음, 지연 최소화 |
| D2 | **컨트롤 플레인**은 Campfire Next.js API 안에 흡수 (별도 호스트 없음) | 리드 의견(중간서버 불필요)과 합치, 신규 인프라 최소 |
| D3 | **Daglo 도커 N대 운영** (N = ⌈동시 강의 수 / 3⌉ + 여유) | Daglo API key당 동시 3세션 quota, 인스턴스 분리로 확장 |
| D4 | **DAGLO_API_KEY는 인스턴스 간 공유**, 추가 발급 불필요 | 실제 운영상 1개 키로 동시 20+ 세션 정상 동작 확인됨. 인스턴스당 3슬롯 제약은 키 quota가 아닌 인스턴스 처리 한계로 추정 |
| D5 | Daglo 도커는 **코드 무수정** blackbox로 운영 | 외부 ECR 이미지(`public.ecr.aws/d2o0f9y6/glob/daglo-vosk:0.0.6`) 그대로 사용. `/healthz`·`segment_seq`·callback POST는 모두 호스트 sidecar로 처리 — Daglo 패치 0건 (2026-05-27 정정, Jigasi 운영 패턴) |
| D6 | **화자 분리는 LiveKit participant_id 기반** (Daglo 자동 diarization 비활성) | 우리는 화자별 트랙이 이미 분리돼 있음, 정확도가 더 높음 |
| D7 | **라이브 자막 미지원** (목표 아님) | 출력은 세션 종료 후 JSON. 요약노트가 진짜 목적 |
| D8 | 도커 장애 시 **클라이언트 무한 backoff 재시도** + **세그먼트(part) 머지** | 장기 강의 무중단 보장, 세션 중단 없이 다른 도커로 이주 |
| D9 | 페일오버 시 음성 손실은 **30초 ring buffer 한도**로 수용 | 메모리 안전 / 단순성. 30초 갭은 요약 품질에 영향 미미 |
| D10 | OCI 업로드는 **호스트 sidecar(systemd 타이머 5min)** 가 수행. Daglo는 `/app/conversations`에 JSON만 떨어뜨림 | Daglo 코드 무수정. Jigasi(`upload-stt-s3.sh` + `stt-uploader-s3.timer`)에서 1년+ 검증된 패턴. awscli + OCI S3-compat 엔드포인트로 sync (2026-05-27 정정) |

---

## 3. 비기능 요구사항

| 항목 | 목표값 |
|---|---|
| 동시 처리 가능 강의 수 | 피크 10개 (여유 12개) |
| STT 지연 (마이크 → JSON 누적) | 2초 이내 (Daglo 자체 + 네트워크) |
| 한 강의 최대 길이 | 4시간 |
| 페일오버 RTO | 5초 (정상 풀 여유 시) |
| 음성 누락 허용치 | 페일오버 1회당 30초 이내 |
| JSON 보관 기간 | 1년 (90일 후 cold storage) |
| 프라이버시 | 학생 동의 시에만 학생 마이크 STT |

---

## 4. 시스템 아키텍처

### 4.1 토폴로지

```mermaid
flowchart TB
  subgraph Browser["사용자 브라우저"]
    LK[LiveKit Client]
    STT[useStt hook]
    AW[AudioWorklet<br/>PCM16/16kHz]
  end

  subgraph Campfire["Campfire (기존)"]
    API[Next.js API<br/>+ 컨트롤 레이어]
    Redis[(Redis<br/>slot map)]
    PG[(Postgres<br/>SttTranscript)]
    SIO[Socket.io<br/>broadcast]
  end

  subgraph LK_Server["LiveKit"]
    SFU[LiveKit SFU]
    WH[Webhook]
  end

  subgraph Daglo["Daglo 풀 (N대)"]
    NX[Nginx]
    D1[daglo-1<br/>3 slot]
    D2[daglo-2<br/>3 slot]
    DN[daglo-N<br/>3 slot]
  end

  subgraph Storage["저장소"]
    OCI[(OCI Object<br/>Storage)]
  end

  LK -->|영상/음성| SFU
  SFU --> WH
  WH -->|room_started/finished| API

  STT -->|① 슬롯 요청| API
  API <-->|할당/조회| Redis
  API -->|메타데이터| PG
  API -->|② wsUrl| STT

  AW -->|③ PCM 직결| NX
  NX --> D1
  NX --> D2
  NX --> DN

  D1 -->|④ JSON 업로드| OCI
  D2 --> OCI
  DN --> OCI

  D1 -->|⑤ upload-complete| API
  API -->|⑥ 페일오버 신호| SIO
  SIO -.->|stt:failover-needed| STT
```

### 4.2 데이터 플레인 vs 컨트롤 플레인

| 구분 | 무엇이 흐르나 | 어디로 흐르나 | 트래픽 양 |
|---|---|---|---|
| **데이터 플레인** | 음성 PCM (실시간) | 브라우저 → Daglo 직결 | 32 kbps × 화자 수 |
| **컨트롤 플레인** | 슬롯 요청, 페일오버, 업로드 콜백 | Campfire API ↔ 클라이언트/Daglo | 매우 적음 (이벤트성) |

**→ Campfire 백엔드는 음성 트래픽을 0 바이트도 처리하지 않는다.**

---

## 5. 컴포넌트별 책임 경계

### 5.1 Daglo 도커 풀 (`glob-daglo-vosk`)

- N대 동시 운영. 각자 독립. **이미지 코드 무수정** — `public.ecr.aws/d2o0f9y6/glob/daglo-vosk:0.0.6` 그대로 사용.
- 책임: WebSocket 수신 → Daglo gRPC 호출 → `/app/conversations/{room_id}/...json` 디스크 저장.
- env: `DAGLO_API_KEY`(인스턴스 공유 OK), `DAGLO_SERVER=apis.daglo.ai:9081`, `WEBSOCKET_HOST=0.0.0.0`, `WEBSOCKET_PORT=2700`(/2701/...).
- OCI 업로드·healthz·callback은 **모두 호스트 sidecar 책임** (§ 5.6).

### 5.6 호스트 sidecar uploader (Option B 핵심)

운영 호스트(`campfire-stt-{N}`)에서 systemd 타이머로 동작. Jigasi 환경의 `upload-stt-s3.sh` + `stt-uploader-s3.timer` 패턴을 OCI Object Storage로 포팅한 것.

- 위치: `/opt/stt/upload-stt-oci.sh` (cloud-init이 작성)
- 트리거: `stt-uploader-oci.timer` — 부팅 후 60s, 이후 5min 주기
- 동작:
  1. `/opt/stt/conversations/**.json` 중 `STABLE_WAIT_SEC` 동안 변경 없는 파일을 후보로
  2. 이미 업로드한 파일은 `STATE_DIR` 마커로 skip
  3. `aws s3 cp` + OCI S3-compat endpoint(`https://{ns}.compat.objectstorage.{region}.oraclecloud.com`)로 업로드
  4. 업로드 성공 시 Campfire `/api/v1/stt/upload-complete`로 HMAC-SHA256(`X-Stt-Signature: sha256=...`) 콜백
  5. PRUNE — 24h 이상 된 로컬 파일/마커 정리
- 환경변수: `/opt/stt/uploader.env` (0600), terraform var → cloud-init 인터폴레이션
- 로그: `/var/log/stt-uploader/stt-uploader.log`

### 5.2 Campfire Next.js API (신규 엔드포인트)

| 엔드포인트 | 메서드 | 역할 |
|---|---|---|
| `/api/v1/stt/session` | POST | 슬롯 할당 요청. 응답 `{wsUrl, sessionToken, dagloId, segmentSeq}` |
| `/api/v1/stt/session/:classId` | DELETE | 슬롯 명시적 회수 (webhook fallback) |
| `/api/v1/stt/upload-complete` | POST | Daglo가 업로드 끝나면 호출 |
| `/api/v1/stt/health` | GET | 풀 상태 조회 (관리자) |
| `/api/v1/admin/stt/drain` | POST | 운영자용 도커 drain (무중단 배포) |

기존 `/api/v1/livekit/webhook` 핸들러에 분기 추가:
- `room_started` → 슬롯 사전 할당
- `room_finished` / 마지막 `participant_disconnected` → STT 세션 종료 트리거

### 5.3 Redis 슬롯 매핑

```
KEY                              VALUE                  TYPE        TTL
─────────────────────────────────────────────────────────────────────
stt:pool                         JSON 배열              string      ∞
stt:slots:{dagloId}              {classId1, classId2}   SET         ∞
stt:assignment:{classId}         "daglo-2"              string      24h
stt:session-token:{token}        HASH                   HASH        12h
stt:circuit:{dagloId}            "open"/"half"/"closed" string      30s
```

**원자성**: 슬롯 할당은 Lua 스크립트로 `SCARD < maxSlots` 검사 + `SADD` 단일 트랜잭션.

### 5.4 브라우저 클라이언트

- 책임: 마이크 트랙 → AudioWorklet 다운샘플 → Daglo WS 송신, 장애 감지, 재시도.
- 새 파일: `apps/web/src/hooks/use-stt.ts`, `apps/web/public/worklets/pcm-encoder.js`.

### 5.5 OCI Object Storage

- 버킷: **`campfire-uploads`** (기존 운영 버킷 재사용, namespace `cnjym6jpawby`, region `ap-seoul-1`)
- 경로: **`stt/{course}/{yyyy-MM}/json/{yyyy-MM-dd}_{course}_stt_part{N}.json`**
  - `{course}`: Daglo가 만든 `/app/conversations/{room_id}/` 디렉토리명 = Campfire `classId`
  - `{N}`: sidecar가 해당 course에 부여하는 증분 segment_seq (페일오버 시 새 N)
- 라이프사이클: 기존 `oci_objectstorage_object_lifecycle_policy.uploads_lifecycle`에 STT prefix 룰 추가 예정 (90→archive / 365→delete).
- 머지본(Phase 2): 별도 prefix `stt/merged/{course}/{yyyy-MM}/`로.

---

## 6. 시퀀스: 정상 흐름

```mermaid
sequenceDiagram
  participant Browser
  participant CampAPI as Campfire API
  participant Redis
  participant LK as LiveKit
  participant Daglo
  participant OCI

  Note over Browser,LK: 강사 강의실 입장
  Browser->>LK: room join
  LK->>CampAPI: webhook room_started
  CampAPI->>Redis: pre-allocate slot (best-effort)

  Browser->>CampAPI: POST /stt/session {classId, participantId}
  CampAPI->>Redis: Lua: pick daglo with free slot
  Redis-->>CampAPI: dagloId=daglo-2
  CampAPI-->>Browser: {wsUrl, sessionToken, segmentSeq:1}

  Browser->>Daglo: WS connect (daglo-2)
  Browser->>Daglo: config msg {room_id, participant_id, segment_seq:1}
  Browser->>Daglo: PCM 청크 (continuous)
  Daglo->>Daglo: gRPC StreamingRecognize
  Daglo->>Daglo: JSON 누적 (로컬 디스크)

  Note over Browser,LK: 강의 종료 (90분 후)
  Browser->>LK: disconnect
  LK->>CampAPI: webhook room_finished
  CampAPI->>Daglo: EOF 신호 (또는 클라가 ws.send eof)
  Daglo->>OCI: PUT transcripts/.../part1.json
  Daglo->>CampAPI: POST /stt/upload-complete
  CampAPI->>Redis: SREM stt:slots:daglo-2 {classId}
  CampAPI->>CampAPI: SttTranscript 레코드 생성
```

---

## 7. 시퀀스: 페일오버 흐름

```mermaid
sequenceDiagram
  participant Browser
  participant CampAPI as Campfire API
  participant SIO as Socket.io
  participant Redis
  participant D2 as Daglo-2 (장애)
  participant D3 as Daglo-3 (정상)
  participant OCI

  Note over D2: 도커 장애 발생
  Browser->>Browser: ws.onclose 감지 (T+0.5s)
  Browser->>Browser: 상태 = reconnecting<br/>ring buffer(30s) 유지

  par 서버 측 헬스체크
    CampAPI->>D2: HEAD /healthz (3회 fail)
    CampAPI->>Redis: mark daglo-2 down
    CampAPI->>SIO: emit stt:failover-needed (class:42)
    SIO-->>Browser: stt:failover-needed
  and 클라 자체 재시도
    Browser->>CampAPI: POST /stt/session<br/>{previousDagloId:"daglo-2", reason:"ws_closed"}
  end

  CampAPI->>Redis: DEL stt:assignment:42
  CampAPI->>Redis: pick new daglo (daglo-3)
  CampAPI-->>Browser: {wsUrl, sessionToken, segmentSeq:2}

  Browser->>D3: WS connect + config (segment_seq:2)
  Browser->>D3: ring buffer flush (최근 30s PCM)
  Browser->>D3: PCM 청크 송신 재개
  Note over Browser: UI 상태 = recording 복귀

  Note over D2,D3: 강의 종료 후
  D2-->>OCI: part1.json (장애 직전까지)
  D3->>OCI: part2.json
  CampAPI->>OCI: 머지 작업<br/>part1 + part2 → merged.json
```

### 7.1 풀이 가득 찬 경우

```mermaid
sequenceDiagram
  participant Browser
  participant CampAPI as Campfire API

  loop exponential backoff (1s, 2s, 4s, 8s, 15s, 30s, 60s, 120s, 300s...)
    Browser->>CampAPI: POST /stt/session
    CampAPI-->>Browser: 503 + Retry-After + reason=pool_full
    Browser->>Browser: UI = "기록 일시중단 (재시도 중)"
    Browser->>Browser: AudioWorklet은 동작 → 30s ring buffer
  end
  Note over Browser,CampAPI: 풀 복구 또는 강의 종료까지 계속
```

---

## 8. JSON 스키마

### 8.1 Daglo가 생성하는 part JSON (기존 스키마 + segment_seq 추가)

```json
{
  "session_info": {
    "room_id": "class-42",
    "filename_base": "2026-05-22_kdt-cld-6th",
    "segment_seq": 1,
    "created_at": "2026-05-22T09:00:00+09:00",
    "last_updated": "2026-05-22T10:30:00+09:00",
    "participants": {
      "user-123": {
        "user_name": "Ross",
        "participant_id": "user-123",
        "first_message_at": "2026-05-22T09:00:05+09:00",
        "message_count": 152,
        "is_moderator": true,
        "stats_id": "Ross-hjy"
      }
    }
  },
  "messages": [
    {
      "message_id": "msg_001",
      "timestamp": "2026-05-22T09:00:05+09:00",
      "user_name": "Ross",
      "participant_id": "user-123",
      "content": "오늘은 스프링 MVC를 배웁니다.",
      "word_count": 5,
      "language": "ko-KR",
      "is_moderator": true,
      "stats_id": "Ross-hjy"
    }
  ],
  "statistics": {
    "total_messages": 152,
    "total_words": 1820,
    "duration_minutes": 90.3,
    "active_participants": 1
  }
}
```

### 8.2 Campfire가 만드는 머지 JSON

```json
{
  "session_info": {
    "room_id": "class-42",
    "merged_from": ["part1.json", "part2.json", "part3.json"],
    "total_segments": 3,
    "gaps": [
      { "between": [1, 2], "duration_ms": 12500, "reason": "failover" }
    ],
    ...
  },
  "messages": [ /* 모든 part의 messages를 timestamp 정렬 + dedup */ ],
  "statistics": { ... }
}
```

---

## 9. 환경 변수 / 기능 토글

### 9.1 env (`apps/web/src/lib/env.ts`)

| 키 | 예시 | 설명 |
|---|---|---|
| `STT_ENABLED` | `true` | 마스터 스위치 (false면 모든 STT 기능 off) |
| `STT_DAGLO_POOL` | JSON 배열 | `[{"id":"daglo-1","url":"wss://stt.campfire.../daglo-1","maxSlots":3},...]` |
| `STT_OCI_BUCKET` | `stt-transcripts` | OCI 버킷명 |
| `STT_OCI_REGION` | `ap-seoul-1` | OCI 리전 |
| `NEXT_PUBLIC_STT_ENABLED` | `true` | 클라이언트 사이드 게이트 |
| `STT_HEALTH_INTERVAL_SEC` | `30` | 풀 헬스체크 주기 |
| `STT_HEALTH_FAIL_THRESHOLD` | `3` | down 판정 연속 실패 횟수 |

### 9.2 system_settings 테이블 (런타임 토글, 30s TTL 캐시)

| 키 | 기본값 | 설명 |
|---|---|---|
| `stt.enabled` | `true` | env보다 우선. 운영 중 즉시 끄기 가능 |
| `stt.allowedRoomKinds` | `["video"]` | 룸 종류 화이트리스트 (video / lounge / voice) |
| `stt.recordStudents` | `false` | 학생 마이크도 STT 할지 |
| `stt.requireConsent` | `true` | 학생 동의 필수 여부 |
| `stt.retryMaxDelaySec` | `300` | 클라이언트 재시도 최대 간격 |

---

## 10. DB 스키마 (Prisma)

```prisma
model SttTranscript {
  id               String      @id @default(cuid())
  classId          String
  sessionId        String      // Daglo의 room_id
  status           SttStatus   @default(IN_PROGRESS)
  segmentCount     Int         @default(1)
  durationMs       Int?
  messageCount     Int?
  participantCount Int?
  mergedOciKey     String?     // 최종 merged.json 경로
  createdAt        DateTime    @default(now())
  completedAt      DateTime?

  class            Class       @relation(fields: [classId], references: [id])
  segments         SttSegment[]
  summary          SttSummary? // phase 2
  failovers        SttFailoverLog[]

  @@index([classId])
  @@index([createdAt])
}

model SttSegment {
  id           String          @id @default(cuid())
  transcriptId String
  segmentSeq   Int
  dagloId      String
  ociKey       String
  durationMs   Int
  messageCount Int
  startedAt    DateTime
  endedAt      DateTime

  transcript   SttTranscript   @relation(fields: [transcriptId], references: [id])

  @@unique([transcriptId, segmentSeq])
}

model SttFailoverLog {
  id              String   @id @default(cuid())
  transcriptId    String
  fromDagloId     String
  toDagloId       String?  // null이면 풀 만석
  reason          String   // "ws_closed" | "health_fail" | "drain" | "pool_full"
  disruptionMs    Int
  createdAt       DateTime @default(now())

  transcript      SttTranscript @relation(fields: [transcriptId], references: [id])
}

model StudentConsent {
  id           String   @id @default(cuid())
  userId       String
  classId      String
  consented    Boolean
  consentedAt  DateTime @default(now())

  @@unique([userId, classId])
}

enum SttStatus {
  IN_PROGRESS
  UPLOADED       // 모든 part 업로드 완료
  MERGED         // 머지 완료
  SUMMARIZING    // 요약 진행 중 (phase 2)
  COMPLETED
  FAILED
  NEVER_STARTED  // 풀이 영영 안 비어서 시작도 못 함
}
```

---

## 11. 인프라 토폴로지

### 11.1 신규 호스트

- `campfire-stt-1`: OCI A1.Flex 4 vCPU / 8 GB
  - 컨테이너: `daglo-1`, `daglo-2`, `nginx-stt`
- `campfire-stt-2`: 동일 스펙
  - 컨테이너: `daglo-3`, `daglo-4`
- (Phase 2) 강의 수 증가에 따라 호스트 추가

### 11.2 도메인 / TLS

- `stt.campfire.likelion.net` → Nginx
- 경로 라우팅: `/daglo-1`, `/daglo-2`, `/daglo-3`, `/daglo-4` → 각 컨테이너 :2700
- Let's Encrypt 인증서 (기존 와일드카드 재사용 가능)

### 11.3 보안

- Daglo 도커는 외부 직접 노출 안 함 — Nginx만 외부 접근.
- WS 핸드셰이크 시 `sessionToken` 헤더 검증 (Campfire API가 발급, Redis에 저장).
- Daglo → Campfire callback은 mTLS 또는 사전 공유 시크릿(`STT_CALLBACK_SECRET`).

### 11.4 도커 증설 절차 (Daglo 1대 추가 시)

> Daglo API key는 인스턴스 간 공유 가능하므로 추가 발급 불필요.

1. `infra/docker-compose.stt.yml`에 `daglo-{N}` 컨테이너 추가 (기존 인스턴스와 동일 `DAGLO_API_KEY` 주입)
2. `infra/nginx/stt.conf`에 `/daglo-{N}` 경로 추가, `nginx -s reload`
3. `STT_DAGLO_POOL` env에 새 인스턴스 항목 추가
4. Campfire 재배포 → 부팅 시 Redis `stt:pool` seed 갱신
5. `GET /api/v1/stt/health` 호출해서 새 도커가 `up` 상태로 잡히는지 확인

**증설 후 인스턴스가 자꾸 fail-fast 하거나 Daglo 응답 에러가 계속 뜨면 Daglo 측에 문의** (API key quota / 동시 처리 한도 재확인).

---

## 12. Phase 분할

### Phase 0: 설계 확정 (이 문서) — 진행 중

- [x] 데이터/컨트롤 플레인 구분
- [x] 페일오버 시퀀스 정의
- [x] JSON 스키마 / DB 스키마 초안
- [ ] 재헌 검토 / Notion 동기화
- [ ] ADR-009로 결정 사항 박제

### Phase 1: PoC (1주)

> 2026-05-27 Option B(sidecar) 결정 후 갱신. Daglo 코드 패치 0건.

- [x] Campfire `/api/v1/stt/session` 엔드포인트 (단순 버전, 풀=1대 가정) — ae67138
- [x] 클라이언트 hook `useStt` + AudioWorklet PCM 인코더 — ae67138
- [x] `stt-pool` 라이브러리 (Lua atomic, HMAC verify, session token) — ae67138
- [x] **Prisma 모델** (`SttTranscript`/`SttSegment`/`SttFailoverLog`/`StudentConsent`) + `SttStatus` enum + 마이그레이션 `20260527090000_add_stt_pipeline` — 2026-05-27 추가 커밋
- [x] **`upload-complete` route**가 lazy upsert로 transcript row create + segment upsert + 누계 갱신 — 2026-05-27 추가 커밋
- [ ] **terraform apply** — `stt_host_count=1` 설정 후 OCI VM 1대 prov
- [ ] DNS A 레코드 `stt.campfire.likelion.net` → public IP
- [ ] `STT_DAGLO_POOL` env 설정: `[{"id":"daglo-1","url":"wss://stt.campfire.likelion.net/daglo-1","maxSlots":3}]`
- [ ] 강의실 1개에서 `useStt` 훅 호출 wiring (강사 마이크 트랙 전달)
- [ ] AudioWorklet PoC 검증 (회의 토픽 A4-1)
- [ ] 30분 강의 1건 캡쳐 → sidecar가 5min 주기로 OCI 업로드 → Campfire callback HMAC OK
- [ ] **Definition of Done**: JSON 100% 캡쳐, OCI 버킷에 `stt/{course}/{yyyy-MM}/json/...` 키로 도착, **`stt_transcripts` 테이블에 row 1건 + `stt_segments`에 segment N건** 적재 확인
- [ ] (운영 전환) certbot으로 self-signed → Let's Encrypt 교체

### Phase 2: 풀화 + 페일오버 (1주)

- [ ] Daglo 도커 4대 + Nginx 라우팅
- [ ] Redis 슬롯 분배 (Lua atomic)
- [ ] 헬스체크 워커
- [ ] 클라이언트 재연결 + ring buffer
- [ ] Socket.io 페일오버 broadcast
- [ ] 세그먼트 머지 잡
- [ ] Circuit breaker
- [ ] **Definition of Done**: 4시간 강의 중 도커 1대 강제 kill해도 JSON 누락 30초 이내

### Phase 3: UX + 운영 도구 (3일)

- [ ] 강의실 헤더에 STT 상태 인디케이터
- [ ] 학생 동의 모달 (`StudentConsent`)
- [ ] 관리자 패널 `/admin/stt` (풀 상태 라이브)
- [ ] `/admin/stt/drain` 운영자 도구
- [ ] Slack 알림 (도커 다운)

### Phase 4: 요약노트 (별도 ADR / 별도 일정)

- 본 문서 범위 밖. 머지된 JSON을 입력으로 받는 별도 파이프라인.

---

## 13. 변경 이력 (Decision Log)

> 모든 설계 변경은 여기 추가. 항목당 한 줄, 자세한 내용은 PR/issue 링크.

| 날짜 | 변경 | 근거 |
|---|---|---|
| 2026-05-22 | 초안 작성 | 재헌 요청, AI Agent 작성 |
| 2026-05-22 | 미디어 중계서버 만들지 않기로 확정 | 리드(재헌) 의견 + LiveKit의 Track Subscribe 일급 지원 |
| 2026-05-22 | Daglo 도커당 별도 API_KEY 운영 결정 | 같은 키면 quota 분산 무의미 |
| 2026-05-22 | 페일오버 시 30초 ring buffer 정책 채택 | 옵션 A 선택 (단순성, 메모리 안전) |
| 2026-05-22 | **D4 정정**: Daglo API key는 인스턴스 간 공유. 추가 발급 불필요 | 실측 1개 키로 동시 20+ 세션 정상 동작. 인스턴스당 3슬롯 제약은 키 quota 아님 |
| 2026-05-22 | § 11.4 도커 증설 절차 5단계 체크리스트 추가 | 운영 빈도 높은 작업의 누락 방지 |
| 2026-05-22 | Part A 리드 회의용 기획 배경 섹션 추가 (A1~A10) | 의사결정 자료를 기술 문서와 분리 |
| 2026-05-22 | A0 "이관 연속성" 프레임 추가, A1/A2/A8/A10에 이관 컨텍스트 반영 | Jigasi→Campfire 이관 회귀를 메우는 작업이라는 핵심 동기 명시 |
| 2026-05-22 | **Part A를 기술 결정 어젠다 6개로 축소** (A1~A6). 비즈니스 정당화/성공 KPI/대안의 가치 비교 등 제거 | 회의 성격이 보고가 아니라 기술 논의. 카피 빼고 합의 필요 항목만 남김 |
| **2026-05-27** | **D5/D10 정정 — Option B(sidecar 패턴) 채택**. Daglo 코드 무수정, OCI 업로드·callback은 호스트 systemd 타이머가 5min 주기로. Jigasi 운영 패턴 그대로. § 5.1·5.5·5.6 갱신. terraform 모듈 `stt_hosts.tf` + `cloud-init-stt.yml` 추가 | 외부 레포 패치 책임자/일정 합의 불필요. 1년+ 검증된 운영 패턴 재사용. 디버깅·로그가 호스트 systemd로 일원화 |
| 2026-05-27 | OCI 버킷을 `stt-transcripts` → `campfire-uploads`(기존)로 통합 + 경로 컨벤션 확정 `stt/{course}/{yyyy-MM}/json/{yyyy-MM-dd}_{course}_stt_part{N}.json` | 사용자(재헌) 요청 경로. 별도 버킷 만들 필요 없음 |
| **2026-05-27** | **Prisma 모델 4종 + SttStatus enum 추가** (마이그레이션 `20260527090000_add_stt_pipeline`). `upload-complete` route에 lazy upsert 로직(transcript 없으면 create, 있으면 reuse + segment upsert + 누계 갱신). CONSTITUTION § 1.2 Tier 2 자율, 파괴적 변경 0 | Phase 1 DoD에 row 추적 포함. OCI 도착 검증을 OCI 키 + DB row로 양쪽에서 확인 가능. Phase 2(머지·room_finished webhook) 진입 부담 최소화 |

---

## 14. Open Questions

> 아직 확정되지 않은 사항. 진행하며 결정.

1. **AudioWorklet에서 LiveKit 마이크 트랙 캡쳐 가능한가** — 같은 `MediaStreamTrack`을 publish하면서 동시에 PCM으로 다운샘플 가능한지 PoC 필요. 안 되면 `getUserMedia`로 별도 트랙 획득 (배터리 영향).
2. **Daglo의 Vosk 호환 프로토콜에 메타 메시지 허용 여부** — `segment_seq` 같은 커스텀 필드를 config 메시지에 넣을 수 있는지. 안 되면 별도 헤더 또는 URL 쿼리스트링.
3. **학생 마이크 STT 정책** — 기본 off지만, 강사가 토론 형식으로 운영할 때 켤 수 있어야 함. UI 어디에 둘지.
4. **요약노트 입력 형식** — Phase 4에서 결정. 머지 JSON을 LLM에 그대로 던질지, 별도 정제 단계 둘지.
5. **다국어** — 영어 강의 지원할 것인가. Daglo는 다국어 지원이지만 현재 ko-KR만 검증.
6. **인스턴스당 3슬롯 제약의 정확한 원인** — API key quota는 아닌 게 확인됨(1개 키로 20+ 동시 동작). 인스턴스 내부 처리 큐 한도일 가능성. 운영 중 fail-fast가 잦아지면 Daglo 측에 문의.

---

## 15. 참고 자료

- `glob-daglo-vosk` 레포 (외부)
- ADR-004 Video Media Server (LiveKit 선정)
- ADR-005 LiveKit Multi-Node Scaling
- ADR-007 Egress Scaling (도커 풀 운영 패턴 참고)
- LiveKit Track Subscribe API: https://docs.livekit.io/
- Vosk WebSocket Protocol
- Jitsi Jigasi (반례 — 우리는 안 만듦)

---

## 16. 코드 변경 영향 범위 (변경 시 갱신)

| 위치 | 변경 종류 | Phase |
|---|---|---|
| `apps/web/src/app/api/v1/stt/session/route.ts` | 신규 | 1 |
| `apps/web/src/app/api/v1/stt/upload-complete/route.ts` | 신규 | 1 |
| `apps/web/src/app/api/v1/stt/health/route.ts` | 신규 | 2 |
| `apps/web/src/app/api/v1/admin/stt/drain/route.ts` | 신규 | 3 |
| `apps/web/src/app/api/v1/livekit/webhook/route.ts` | 분기 추가 | 2 |
| `apps/web/src/lib/stt-pool.ts` | 신규 (Lua 슬롯 할당) | 1 |
| `apps/web/src/lib/stt-pool-health.ts` | 신규 (헬스체크 워커) | 2 |
| `apps/web/src/lib/stt-merge.ts` | 신규 (세그먼트 머지) | 2 |
| `apps/web/src/lib/env.ts` | STT_* 키 추가 | 1 |
| `apps/web/src/lib/system-settings.ts` | stt.* 키 등록 | 1 |
| `apps/web/src/hooks/use-stt.ts` | 신규 | 1 |
| `apps/web/src/hooks/use-stt-status.ts` | 신규 | 3 |
| `apps/web/src/components/stt/status-indicator.tsx` | 신규 | 3 |
| `apps/web/src/components/stt/consent-modal.tsx` | 신규 | 3 |
| `apps/web/public/worklets/pcm-encoder.js` | 신규 | 1 |
| `apps/api/src/socket/stt-handler.ts` | 신규 | 2 |
| `prisma/schema.prisma` + `prisma/migrations/20260527090000_add_stt_pipeline/` | 모델 4개 + enum 1개 + Class/User relation | **1** (2026-05-27 추가) |
| `infra/docker/docker-compose.stt.yml` | 신규 (리뷰용 미러본) | 1 |
| `infra/nginx/stt.conf` | 신규 (리뷰용 미러본) | 1 |
| `infra/terraform/stt_hosts.tf` | 신규 (OCI VM prov) | 1 |
| `infra/terraform/cloud-init-stt.yml` | 신규 (Daglo + nginx + sidecar 부트스트랩) | 1 |
| `infra/terraform/variables.tf` | `stt_*`·`daglo_api_key`·`stt_callback_secret` 추가 | 1 |
| `infra/terraform/outputs.tf` | `stt_public_ips` 등 추가 | 1 |
| Daglo 도커 (외부 레포) | **수정 없음** — Option B로 sidecar가 대체 | — |

---

**문서 끝**. 변경 사항은 § 13에 한 줄 추가하고 본문 갱신하세요.
