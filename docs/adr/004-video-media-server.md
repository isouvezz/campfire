# ADR-004: Video Media Server (LiveKit Self-Hosted)

- **Status**: Proposed
- **Date**: 2026-04-22
- **Deciders**: 재헌
- **Related**: ROADMAP Phase 1 Week 3, ADR-001, ADR-002, ADR-003

## Context

본 플랫폼은 라이브 화상 강의 기능을 제공해야 합니다. 기존 멋사는 Jitsi를 사용했으나, JVB(Jitsi Videobridge) 과부하로 다운되어 Zoom으로 긴급 전환한 사고 이력이 있습니다. 이번 플랫폼에서는 이 구조적 문제를 근본적으로 해결해야 합니다.

주요 요구사항:

- **SFU 아키텍처**: 강의 시나리오(1명 발표 + 다수 시청)에 최적인 Selective Forwarding Unit
- **규모**: 강사 1 + 수강생 50~100명/세션, 피크 동시 3~4세션
- **기능**: 화면 공유(강사 전용), 마이크·카메라 토글, 발표자/참가자 뷰 전환, 참가자 목록
- **Phase 2 기능**: 브레이크아웃 룸, 녹화(Egress), 출석 자동 체크, 근접 음성(메타버스 연동)
- **성능 목표**: 화상 연결 p95 < 3s, WebRTC 연결 성공률 > 95% (PROJECT_CONTEXT 4.3)
- **셀프호스팅**: 기존 OCI 인프라 활용, 데이터 주권 확보
- **안정성**: Jitsi JVB 사고 재발 방지 — 리소스 효율성과 확장성이 핵심
- **Phase 1 일정**: Week 3에 기본 화상 통합 완성 (⚠️ Review Gate 영역)

## Options Considered

### Option A: LiveKit (Self-Hosted)

- 설명: Go 기반 오픈소스 SFU 서버. WebRTC를 추상화한 SDK 제공. Docker로 셀프호스팅.
- 장점
  - **리소스 효율**: Go 기반으로 Jitsi(Java) 대비 메모리·CPU 사용량 현저히 낮음
  - **SFU 특화**: Selective Forwarding에 최적화된 아키텍처
  - **React SDK 공식 지원**: `@livekit/components-react`로 UI 빠르게 구축
  - **Egress/Ingress 내장**: 녹화, RTMP 입력 등 Phase 2 기능 대비
  - **룸 관리 API 완비**: 서버 사이드에서 참가자 제어 (음소거, 강제 퇴장 등)
  - **Spatial Audio 지원**: Phase 2 메타버스 근접 음성에 활용 가능
  - **셀프호스팅 + 클라우드 하이브리드**: 필요 시 LiveKit Cloud로 전환 가능
  - **활발한 개발**: 주 단위 릴리스, 빠른 이슈 대응
- 단점
  - **TURN 서버 구성 필요**: NAT 뒤 사용자 대응을 위해 별도 TURN 설정
  - **셀프호스팅 운영 부담**: 모니터링, 업데이트, 장애 대응 자체 수행
  - **WebRTC 런타임 디버깅**: AI 자율 개발이 어려운 영역 (Review Gate 지정 이유)
  - 상대적으로 신생 프로젝트 (2021~, 단 성장 빠름)
- 예상 비용: 3~5일 (Docker 구성 + 토큰 API + 기본 UI) + TURN 설정 1일

### Option B: Jitsi 유지

- 설명: 기존 Jitsi Meet + JVB 인프라를 그대로 사용하거나 업그레이드
- 장점
  - 기존 인프라·운영 경험 활용
  - 풍부한 기능 (채팅, 화면 공유, 녹화 등 올인원)
  - 대규모 커뮤니티, 문서 풍부
- 단점
  - **JVB 과부하 사고 재발 가능성**: Java 기반, 고동시성에서 메모리·CPU 급증
  - **대규모 세션 확장성 제약**: JVB 수평 확장 설정 복잡 (Ocastrator, Ocelot)
  - **리소스 효율 낮음**: 같은 규모 대비 LiveKit보다 2~3배 메모리 사용
  - **근접 음성 같은 고급 기능 제약**: Jitsi 아키텍처에서 구현 어려움
  - **커스터마이징 부담**: React SDK가 있으나 추상화 수준이 낮음
  - iframe 통합 시 우리 디자인 시스템과 일관성 유지 어려움
- 예상 비용: 1~2일 (기존 인프라 연결) + 안정화 리스크 높음
- 참고: 기존 Jitsi 자산은 전환 완료 전까지 유지 (PROJECT_CONTEXT 4.2)

### Option C: mediasoup 직접 사용

- 설명: Node.js 기반 저수준 SFU 라이브러리. WebRTC 미디어 처리를 직접 제어.
- 장점
  - **완전한 제어권**: 미디어 라우팅, 코덱, 대역폭 정책을 세밀하게 조정 가능
  - **Node.js 생태계**: 백엔드 스택과 언어 통일
  - **경량**: 필요한 기능만 구현하여 최소 리소스
- 단점
  - **저수준 라이브러리**: 룸 관리, 시그널링, 녹화, TURN 연동을 모두 직접 구현
  - **Phase 1 일정에 부적합**: 안정적인 화상 서비스를 밑바닥부터 만드는 데 4~6주
  - **WebRTC 전문 지식 필요**: 시그널링 프로토콜, ICE, DTLS 등 깊은 이해 필요
  - **운영 도구 부재**: 모니터링, 녹화, 참가자 관리 도구를 모두 직접 구축
- 예상 비용: 4~6주
- 재검토 조건: LiveKit으로 해결 불가한 특수 요구사항 발생 시 (PROJECT_CONTEXT 4.2)

### Option D: Agora / Twilio Video (SaaS)

- 설명: 관리형 WebRTC 서비스에 화상 기능을 위임
- 장점
  - **인프라 관리 불필요**: 글로벌 분산, 자동 확장, TURN 내장
  - **SDK 완성도 높음**: React SDK, 녹화, 브레이크아웃 등 즉시 사용
  - **안정성 검증**: 대규모 서비스 운영 실적
- 단점
  - **월 운영 비용 부담**: Agora 기준 무료 10,000분/월, 이후 $3.99/1,000분
    - 50명 × 3시간 × 주 2회 × 월 4주 = ~1,200시간/월 → 약 $300~500/월
    - 규모 확장 시 월 $1,000+ 예상
  - **내부 교육 플랫폼의 데이터 주권**: 미디어 스트림이 외부 서버 경유
  - **종속성**: 서비스 약관 변경, 가격 인상에 취약
  - **커스터마이징 제약**: 근접 음성 등 메타버스 연동 기능 구현 제한
  - **셀프호스팅 불가**
- 예상 비용: 1~2일 (설정) + 월 $300~1,000+
- 재검토 조건: 셀프호스팅 운영 부담이 과도하다고 판단될 시 (PROJECT_CONTEXT 4.2)

## Decision

**Option A (LiveKit Self-Hosted)** 채택.

이유:

1. **Jitsi 사고 근본 해결**: Go 기반으로 동일 규모 대비 리소스 사용량 대폭 감소, JVB 과부하 패턴 재발 방지
2. **Phase 1 속도**: React SDK로 Week 3에 기본 화상 UI 구현 가능. mediasoup(4~6주)이나 자체 구현 대비 압도적 속도
3. **Phase 2 확장성**: Egress(녹화), 브레이크아웃, Spatial Audio가 내장 — 메타버스 근접 음성까지 대응
4. **비용**: 셀프호스팅으로 SaaS 대비 월 $300~1,000 절감. OCI 기존 인프라 활용
5. **제어권**: 셀프호스팅으로 데이터 주권 확보, 필요 시 LiveKit Cloud로 전환 가능
6. **생태계**: 서버 API(Go) + 클라이언트 SDK(React, JS) + 녹화(Egress) + 모니터링이 통합된 플랫폼

## Consequences

### Positive

- Jitsi 대비 2~3배 리소스 효율 → 동일 서버로 더 많은 세션 처리
- React SDK로 발표자 뷰, 화면 공유, 참가자 목록 등 빠르게 구현
- Phase 2 녹화·브레이크아웃·근접 음성이 LiveKit 네이티브 기능으로 해결
- 서버 사이드 룸 관리 API로 강사 도구(전체 음소거, 강제 퇴장) 구현 용이

### Negative

- TURN 서버 별도 구성·운영 필요 (coturn 또는 LiveKit 내장 TURN)
- 셀프호스팅 운영 부담: 버전 업데이트, 모니터링, 장애 대응
- WebRTC 런타임 이슈 디버깅 난이도 — Review Gate로 프로젝트 오너 직접 개입 (PROJECT_CONTEXT 7.1 R1)
- 상대적으로 신생 프로젝트 — 엣지 케이스에서 문서 부족 가능

### Neutral

- LiveKit 토큰은 ADR-002의 JWT 인증 이후 별도 발급 (사용자 JWT → LiveKit Access Token 변환)
- Docker Compose에 LiveKit Server + Redis(ADR-003과 공유) 추가

## Implementation Notes

### Docker Compose 구성

```yaml
# infra/docker/docker-compose.yml
livekit:
  image: livekit/livekit-server:latest
  ports:
    - "7880:7880"   # HTTP API
    - "7881:7881"   # RTC (WebRTC)
    - "7882:7882"   # TURN/TLS
  environment:
    - LIVEKIT_KEYS=devkey:secret
  volumes:
    - ./livekit.yaml:/etc/livekit.yaml
  command: --config /etc/livekit.yaml --dev
```

### 토큰 발급 API (⚠️ Review Gate)

```typescript
// apps/api/src/livekit/token.ts
import { AccessToken } from 'livekit-server-sdk';

export function createLiveKitToken(
  userId: string,
  roomName: string,
  role: UserRole,
): string {
  const token = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, {
    identity: userId,
    name: userName,
  });
  
  token.addGrant({
    room: roomName,
    roomJoin: true,
    canPublish: role === 'INSTRUCTOR' || role === 'TA',
    canSubscribe: true,
    canPublishData: true,
  });
  
  return token.toJwt();
}
```

### 관련 코드 경로

- `apps/api/src/livekit/**` — LiveKit 토큰·룸 관리 (⚠️ Review Gate)
- `apps/web/src/features/video/` — 화상 탭 UI
- `infra/docker/livekit.yaml` — LiveKit 서버 설정 (⚠️ Review Gate)
- `packages/shared/src/contracts/video.ts` — 화상 관련 타입 계약

### 권한 모델

| 역할 | 발표(publish) | 구독(subscribe) | 화면 공유 | 룸 관리 |
|---|---|---|---|---|
| 강사 | O | O | O | O |
| 조교 | O | O | X (Phase 2에 확장) | 일부 |
| 수강생 | X (요청 시 허용) | O | X | X |

### 탭 전환 정책 (PROJECT_CONTEXT 3.2)

- **화상 탭 → 채팅 탭**: LiveKit 연결 유지, PiP(Picture-in-Picture)로 축소 표시
- **채팅 탭 → 화상 탭**: 기존 연결이 있으면 재구독, 없으면 새 연결
- **메타버스 탭 → 다른 탭**: 메타버스만 연결 끊음, 화상은 유지

## Revisit Triggers

- 셀프호스팅 운영 부담이 과도하다고 판단될 시 → LiveKit Cloud 또는 SaaS 전환 검토
- 동시접속 800명 초과 시 → LiveKit 서버 수평 확장(multi-node) 설정 필요
- LiveKit 주요 버전업 시 → 마이그레이션 영향도 확인
- 월 인프라 비용이 SaaS 비용을 초과할 경우 → Agora/Twilio 재검토
- mediasoup 수준의 세밀한 미디어 제어가 필요한 경우 발생 시

## References

- [LiveKit Documentation](https://docs.livekit.io)
- [LiveKit Server (GitHub)](https://github.com/livekit/livekit)
- [LiveKit React Components](https://docs.livekit.io/reference/components/react/)
- [livekit-server-sdk (Node.js)](https://github.com/livekit/server-sdk-js)
- PROJECT_CONTEXT.md Section 4.1, 4.2, 7.1
