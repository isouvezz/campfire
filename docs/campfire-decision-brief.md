# Campfire 도입 결정 자료

## 결론

교육운영혁신 프로젝트로 Jitsi + Rocket.Chat을 하나의 플랫폼으로 통합하고 UI/UX를 대규모로 수정해야 한다. 기존 시스템 위에 이 작업을 얹으면 아래 한계들을 그대로 안은 채 큰 비용을 쓰게 된다. **같은 규모의 작업이면 자체 구축이 합리적이다.**

## 결정의 배경 — 어차피 큰 작업이 들어온다

- 교육운영혁신 프로젝트: **Jitsi + Rocket.Chat 단일 플랫폼 통합 + UI/UX 대규모 수정** 요구.
- 동시 진행: **Rocket.Chat 8 마이그레이션** — 7 버전 사내 커스터마이징 재이식 필요. 8 버전 변경 폭이 커서 재이식이 사실상 재작성.
- 둘 다 큰 비용이고, 어떻게 해도 피할 수 없다.
- 같은 비용이면 **재사용 가능한 우리 자산**을 만든다.

## Status Quo vs. Campfire

| 영역 | Jitsi + Rocket.Chat | Campfire |
|---|---|---|
| 버전 업데이트 비용 | 메이저마다 커스터마이징 재이식 + 회귀 테스트 (현재 7→8 진행 중) | 자체 통제. 일정·범위 우리가 결정 |
| 운영 서버 | 다수 인스턴스 개별 배포·관리 | 단일 배포 파이프라인 |
| 1000명 동접 확장 | JVB Octo 다중화 manual ops | LiveKit multi-node native, 노드 추가 ~30분 |
| 사용자 문제 대응 | 카메라·입장 실패 안내 부재 → 엔지니어 1:1 개입 | 자체 UX. 명확한 에러·복구 가이드 |
| 커스터마이징 | 코어 수정 → 사이드이펙트 + 다음 버전 회귀 | 도메인 모델·UI 자유 |
| 데이터 통합 | 두 시스템에 사용자/세션/권한 동기화 보정 | 단일 Prisma 스키마 |
| 인증 | Rocket.Chat + Jitsi 별도 동기화 | NextAuth v5 단일 세션 |
| 라이선스 | Mongo · Rocket.Chat EE 일부 commercial | LiveKit Apache 2.0 + 자체 코드 |

## 운영 중 누적된 이슈

1. **Rocket.Chat 메이저 업데이트마다 커스터마이징 재이식.** 변경 폭이 커서 cherry-pick 불가, 재작성. 다음 버전에서 또 풀림.
2. **서버 대수 많음.** Jitsi 스택 5종 + Rocket.Chat 스택 + 동기화 사이드카. 배포·모니터링·롤백 각자.
3. **커스터마이징 한 버그가 다음 버전에 또 발생.** 누적되지 않는 노동.
4. **Jitsi 환경 이슈 시 사용자에게 원인 안내 없음.** 엔지니어가 1:1로 개입해 해결. Zoom·Discord에선 발생하지 않거나 사용자가 자가 해결.

## Campfire 진척 (2026-05-14)

- Phase 1 POC 완료. 핵심 시나리오 6종 동작: 채팅 · 강의 · 녹화 · 라운지 · 자동 메시지 · Activity tracking.
- 100명 라운지 SFU CPU ~2%, packet loss <0.1%.
- 1000명 단일 노드 처리 이론상 가능, multi-node prep 완료.
- 단일 코드베이스: `apps/web` + `apps/admin` + `apps/api` / PostgreSQL 16 / Prisma 단일 스키마.

## 기각한 대안

- **LiveKit Cloud** — 종속·비용·자체 운영 노하우 상실.
- **Zoom / Google Meet API** — 라이선스 비용 + UX 분리 + 데이터 외부 보관.
- **Discord** — 교육 도메인 권한 모델 부재.
- **Jitsi + Mattermost** — Rocket.Chat과 동일 패턴 예상.

## 비용

| 항목 | 비용 |
|---|---|
| Phase 1 POC | 4주 (완료) |
| Phase 2 Production | 4~6개월 |
| 인력·인프라 예산 | 별첨 |

ROI: 운영 기간 ≥ 12개월 또는 동시 클래스 ≥ 5개 도달 시점.

## 요청

- Phase 2 진입 승인
- Rocket.Chat 8 재이식 중단 (7 보안 패치만 유지)
- 병행 운영 기간 합의 (전환 완료까지 Jitsi + Rocket.Chat 유지)
