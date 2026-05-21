# 강의 멀티 디바이스 (Viewer 모드 분리) Spec

**작성일**: 2026-05-21
**Status**: Accepted (검토 1차 완료)

## Problem

캠 없는 학생이 **모바일/태블릿=카메라(얼굴 publish), PC=강사 화면 시청**으로 강의 참여하는 실 시나리오. 현재 LiveKit identity 유니크 정책 때문에 같은 계정 2 디바이스 동시 입장 시 첫 번째 connection이 강제 disconnect되어 불가능.

## Approach

LiveKit token 발급 시 **mode 파라미터**를 추가해 publisher / viewer 분리:

| 모드 | identity 형식 | 권한 | 동시 device |
|---|---|---|---|
| **publisher** | `userId` | canPublish: true (mic/cam/screenShare) | **1 device 제약** (LiveKit unique enforce) |
| **viewer** | `userId:viewer-{nonce}` | canPublish: false, canSubscribe: true | **무제한** |

**적용 범위**: 강의(`class-{classId}`) **만**. voice/라운지는 현행 1 device (변경 없음).

## Server-side 자동 모드 결정 (deviceId로 본인 동일 device 식별)

클라가 mode 안 보내거나 `'auto'`로 보내면 token route가 결정:

```
1. 클라 → POST /api/livekit/token { mode: 'auto' | 'publisher' | 'viewer', deviceId }
   - deviceId: localStorage 'campfire:deviceId' (브라우저 영구, uuid)
2. server: mode='auto'이면 LiveKit RoomService.listParticipants('class-{classId}')로 본인 publisher 활성 체크
   - 본인 publisher 활성 + metadata.deviceId === 요청 deviceId → publisher 발급
     (reconnect/takeover. 자기 자신의 잔재 publisher 정리하고 새 publisher 활성)
   - 본인 publisher 활성 + 다른 deviceId → viewer 발급 (다른 device임)
   - 본인 publisher 없음 → publisher 발급
3. mode='publisher' 명시: takeover (LiveKit이 기존 동일 identity disconnect)
4. mode='viewer' 명시: 항상 viewer로 발급
5. AccessToken metadata에 { deviceId } 저장 → LiveKit participant.metadata로 노출
```

**중요**: deviceId 없이 자동 viewer 결정 시 자기 자신의 잔재 publisher를 다른 device로
오인해 viewer 발급 → 모바일 카메라 사용 불가 + reconnect loop 발생 (a498b17 hotfix
로 임시 비활성된 상태). deviceId 메커니즘으로 정상화.

## DwellSession 기록 정책

**viewer도 기록** (출석/트래킹 용도). publisher와 분리하기 위해 `metaJson`에 mode 저장:

```json
{ "mode": "publisher" }  // 또는 "viewer"
```

- 운영자 출입 기록 UI에서 mode별 분리 표시: "📹 카메라 입장" / "👁 시청 입장"
- 출석 집계 시 publisher OR viewer 둘 다 카운트 가능 (정책 별도)
- LiveKit webhook syncParticipantDwell에서 identity prefix(`:viewer-`)로 mode 판별 → metaJson에 저장

## Publisher 강제 전환 UX

viewer가 publisher 모드로 전환 시 **단순 확인 모달**:

```
"다른 디바이스의 카메라가 끊깁니다.
 현재 모바일에서 카메라 사용 중 — 이 PC로 전환할까요?"
                                      [취소] [전환]
```

- 전환 동작: 새 publisher token 발급 + LiveKit reconnect. LiveKit이 기존 publisher device(모바일) 강제 disconnect.
- 모바일은 LiveKit disconnect 이벤트로 끊김 감지 → "다른 디바이스에서 사용 중" 화면 + viewer로 재진입 버튼 (기존 disconnect overlay 재활용)

## Viewer UX

- viewer 진입 시 강의 화면 상단 banner: **"다른 디바이스에서 카메라 사용 중 · 시청 전용 모드"** + [카메라 모드로 전환] 버튼
- 컨트롤바 cam/mic 버튼 disabled (canPublish:false라 token level 강제)
- ParticipantsPanel/그리드 — viewer는 표시 X (canPublish 없으니 카메라 publish 없음. participants 목록엔 viewer mode tag 분리)
- 매니저 패널은 "시청 중 N명" 별도 카운트 노출

## 영향 범위

### 변경 필요
| 위치 | 변경 |
|---|---|
| `apps/web/src/lib/livekit-identity.ts` (신규) | `parseUserId(identity)`, `isViewerIdentity(identity)` helper |
| `apps/web/src/app/api/livekit/token/route.ts` | body `mode?: 'auto'\|'publisher'\|'viewer'` (default auto). server-side 자동 결정 |
| `apps/web/src/features/video/hooks/useLiveKit.ts` (또는 connect 호출처) | token 요청에 mode 전달, 응답에서 결정된 mode 받아 state 저장 |
| `apps/web/src/features/video/components/VideoRoom.tsx` | viewer banner + "카메라 모드 전환" 버튼 + 확인 모달 + cam/mic 컨트롤 자동 disable (canPublish=false라 LiveKit이 차단) |
| `apps/web/src/features/video/components/ParticipantsPanel.tsx` | identity prefix로 mode 판별. viewer는 카메라 row 대신 별도 "시청 중" 섹션 (매니저만) |
| `apps/web/src/features/video/components/FocusedAside.tsx` | parseUserId로 본인 판단. viewer는 자연 제외 (publish 없음) |
| `apps/web/src/app/api/v1/livekit/webhook/route.ts` syncParticipantDwell | identity → userId 추출, viewer면 metaJson `{mode: 'viewer'}` 기록 |
| `apps/web/src/app/api/v1/classes/[id]/lecture-attendance/route.ts` | 응답에 mode 필드 추가 (DwellSession.metaJson에서 추출) |
| `apps/web/src/features/video/components/LectureAttendanceModal.tsx` | mode별 아이콘/뱃지 표시 |

### 변경 불필요
- voice/lounge token route — viewer 모드 미적용 (1 device 현행)
- chat/socket — LiveKit 독립

## 검증 시나리오

1. **시나리오 A — 정상 multi-device**
   - 모바일 publisher 입장 → 카메라 publish, DwellSession (publisher mode)
   - PC에서 같은 계정 강의 입장 → server 자동 viewer 결정 → viewer로 join
   - 모바일 그대로, PC는 시청 + viewer banner 표시. DwellSession 2개 (publisher + viewer)
   - 출입 기록에 "이수강 (카메라 입장)" + "이수강 (시청 입장)" 분리

2. **시나리오 B — publisher 전환**
   - 시나리오 A 상태에서 PC가 "카메라 모드 전환" 클릭 → 확인 모달 → 전환
   - 모바일 LiveKit disconnect 이벤트 → "다른 디바이스에서 사용 중" 화면
   - PC publisher, DwellSession 새 row (PC publisher)

3. **시나리오 C — viewer 일반**
   - 사용자가 처음부터 viewer로 명시 진입 (모드 선택 UI에서)
   - 본인 publisher 없으면 publisher가 default라 명시 viewer 요청 시 그대로 viewer

4. **시나리오 D — 본인 외 publisher**
   - 강사가 publisher. 학생 viewer 진입 → 정상. 시청 카운트만 증가
   - 학생이 mode=auto로 진입하면 본인 publisher 없으니 publisher 모드. 의도와 다를 수도 — auto는 "본인 publisher 활성 시만 viewer"라 정상

## Migration / Backward Compatibility

- 기존 DwellSession 데이터에 metaJson `{mode: 'publisher'}` 추정 (어차피 이전엔 publisher만 있었음)
- back-fill 마이그레이션: `UPDATE dwell_sessions SET meta_json = '{"mode":"publisher"}'::jsonb WHERE type='VIDEO_LECTURE' AND meta_json IS NULL;` (선택 — UI에서 null이면 'publisher' 가정으로 fallback 가능)

## 작업 단계 (plan에서 task로 풀 예정)

1. `lib/livekit-identity.ts` helper + 단위 테스트
2. token route에 mode 파라미터 + server-side 자동 결정
3. webhook syncParticipantDwell에 parseUserId + metaJson mode 기록
4. lecture-attendance 응답에 mode 추가
5. useLiveKit (또는 connect) mode state 관리 + viewer 자동 fallback
6. VideoRoom viewer banner + 모드 전환 모달
7. ParticipantsPanel viewer 분리 표시
8. LectureAttendanceModal mode 뱃지
9. 운영 검증 (2 device 시뮬)

## 비채택안

| 안 | 이유 |
|---|---|
| device suffix 모든 identity (publisher 포함) | 모든 사용처 sweep ~1일. 사용자 시나리오 90% 커버는 viewer 분리로 충분 |
| LiveKit egress HLS viewer | 새 인프라 부담, UX 분리 |
| 30초 grace period (다른 device 거부 옵션) | 구현 복잡, 단순 확인 모달로 충분 |
| voice/lounge에도 viewer 적용 | 강의와 컨텍스트 다름 (음성/그룹 활동은 1 device 자연). 작업량 +30% |
