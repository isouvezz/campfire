# STT 마이그레이션 검토 — Jitsi/Jigasi → LiveKit Agents

> **상태**: 검토만, 도입 미결정. 추진 시 본 문서 기반으로 spec/plan 작성.

## 배경

이전 라이브룸 서비스(Jitsi 기반)에서는 **Jigasi + Daglo VOSK** 조합으로 한국어 강의 자막을 처리.
현재 campfire는 LiveKit 기반이라 Jigasi 그대로 못 씀. STT 도입 시 Daglo VOSK 자산을 어떻게 재활용할지 정리.

## 이전 Jitsi 구조 (참고)

원본 노션:
- [Jigasi STT S3 자동 업로드 시스템 구축 가이드](https://www.notion.so/likelion/Jigasi-STT-S3-26f44860a4f480ecb4eefb9b59860f9c)
- [[new] 라이브룸 Jigasi 서버 설정 가이드](https://www.notion.so/likelion/new-Jigasi-35144860a4f480a7b481edb3856f25c4)

### 인프라
- 별도 OCI 인스턴스 (`VM.Standard.E4.Flex`, 8 vCPU / 64 GB / 50 GB)
- Ubuntu 22.04 + Docker

### 컨테이너 구성
- **Jigasi**: Jitsi 회의의 audio를 XMPP로 받아 STT 게이트웨이로 동작
- **Daglo VOSK 서버**: docker 이미지, `ws://2700`에서 VOSK 표준 프로토콜 수신
- 통신: Jigasi가 audio를 Daglo VOSK로 send → STT 결과 받음
- 같은 docker 네트워크 (`meet.jitsi`)

### Transcript 저장 & 업로드
- Jigasi가 `conversations/{room_name}/json|txt/` 디렉토리에 결과 dump
- `upload-stt-s3.sh` bash 스크립트 + systemd timer (5분 주기)로 S3 sync
- 안정성 체크 (mtime/size 변화 감시), 24h 이상 로컬 파일 자동 정리
- 결과: `s3://prod-likelion-liveroom-storage/stt/{room}/json/YYYY-MM/`

### 운영
- KST 08:15 Jigasi 재시작, 08:17 VOSK 재시작 (cron)
- promtail + node-exporter 모니터링

## LiveKit 마이그레이션 매핑

| Jitsi (이전) | LiveKit (마이그레이션 안) |
|---|---|
| Jigasi (Jitsi 전용 게이트웨이) | **LiveKit Agents Python worker** (room에 참가자로 join, audio track 수신) |
| Daglo VOSK 컨테이너 (`ws://2700`) | **그대로 재활용** — Agents가 VOSK 표준 websocket 클라이언트로 연결 |
| DAGLO_API_KEY | **그대로 사용** (라이선스 확인 필요) |
| conversations/{room}/ → S3 (5분 batch) | **실시간** — Agents가 DB(`Transcript` 신규 모델)에 직접 저장, S3 업로드 선택 |
| 별도 8 vCPU 인스턴스 | OCI 인스턴스 1대 (Agents + VOSK 같은 docker compose) 또는 분리 |
| systemd timer 5분 batch | 불필요 (real-time stream) |
| KST 08:15/08:17 일일 재시작 cron | docker restart unless-stopped + healthcheck로 대체 |

## LiveKit Agents 패턴

- Python/Node.js framework. `apps/agents/` 패키지 신규
- LiveKit room의 audio track을 받아 STT pipeline 실행
- LiveKit 표준 STT plugin (Deepgram, Whisper, Google 등)을 쓰거나 **custom STT class** 작성
- 결과를 LiveKit data channel로 publish → 강의 client가 자막 실시간 표시
- 또는 API call로 DB 저장 + 사후 자막 표시

### VOSK plugin 부재
- LiveKit Agents에 표준 VOSK plugin **없음**
- 대신 LiveKit이 공식 지원하는 "custom STT provider" 패턴 사용 (Pipeline nodes 문서 참조)
- VOSK websocket 클라이언트는 Python 200-500 lines 정도

## 사전 검증 필요 항목

| 항목 | 우려 | 확인 방법 |
|---|---|---|
| **VOSK 프로토콜 호환** | Daglo가 표준 VOSK인지 자체 변형인지 | `wscat ws://localhost:2700`으로 수동 ping + PCM 보내기 |
| **API key 라이선스** | 같은 DAGLO_API_KEY로 LiveKit 환경에서 사용 가능한지, 별도 발급 필요한지 | Daglo 영업/계약 확인 |
| **Docker 이미지 접근** | image registry 위치 (public Docker Hub? private?) | 운영 Jigasi 인스턴스 `docker images` 확인 |
| **Sample rate 변환** | LiveKit Opus(48kHz) → VOSK 16kHz | LiveKit Agents SDK 표준 처리 |
| **Multi-tenant 동시성** | 여러 강의실 동시 STT 한 VOSK 서버가 감당 가능한지 | 이전 운영 데이터 (동시 N 라운지 처리 했는지) |

## 작업 phase 견적 (전체 도입 시)

| Phase | 작업 | 시간 |
|---|---|---|
| 0 | 검증 (위 5개 항목) | 0.5-1일 |
| 1 | `apps/agents/` Python worker 신규 — LiveKit Agents Python SDK | 4-6h |
| 2 | Custom VOSK STT class — LiveKit Agents STT 인터페이스 + Daglo VOSK websocket | 4-6h |
| 3 | Daglo VOSK 컨테이너를 OCI docker-compose에 추가 | 1-2h |
| 4 | Transcript 저장 — Prisma `Transcript` 모델 추가 + Agents가 API call | 3-4h |
| 5 | 실시간 자막 UI (강의 VideoRoom에 표시) — 선택 | 4-6h |
| 6 | docker compose 통합 + 배포 + 검증 | 3-4h |
| **합** | | **15-25h ≈ 2-3일 (검증 제외)** |

## 대안 (Daglo 재활용 안 할 경우)

| 옵션 | 장점 | 단점 |
|---|---|---|
| **Deepgram Nova-3 multi** | 표준 plugin, 다국어 streaming 우수 | 영어 강세, 한국어 정확도 다글로 대비 미검증, API 비용 |
| **OpenAI Whisper (Simplismart)** | 표준 plugin, 한국어 정확도 ↑ | 비실시간 (segment 단위), 라이브 자막 X |

## 도입 시 활용 시나리오

1. **강의 자막** (실시간 또는 사후)
2. **녹화 영상 자막** — egress 녹화와 별개 저장 → 검색·요약 가능
3. **TIL/Lab 음성 메모 → 텍스트**
4. **AI 튜터 (STT → LLM → TTS)** — 학생 질문 → 자동 응답

## 다음 액션 (도입 결정 시)

1. 사전 검증 (Phase 0) 진행 — Daglo VOSK 컨테이너 직접 ws 연결 테스트, 라이선스 확인
2. Phase 1 POC — 단일 강의에서 한국어 자막 실시간 표시 + DB 저장
3. 검증 OK 시 Phase 2-6 전체 spec/plan 작성
