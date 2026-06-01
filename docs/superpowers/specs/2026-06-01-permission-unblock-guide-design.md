# 강의 prejoin 권한 거부 감지 + 브라우저별 해제 안내 설계

**작성일:** 2026-06-01
**상태:** 설계 승인됨(구두) → 구현 계획 진행

## Goal

강의 prejoin(`LecturePrejoin`)에서 카메라/마이크 권한이 **거부(denied)** 된 사용자에게, 헛도는 "다시 시도" 대신 **브라우저별 정확한 차단 해제 단계**를 안내하고, 사용자가 설정을 바꾸면 **자동으로 미리보기를 복구**한다.

## 배경 (현재 LecturePrejoin)

- `acquire()`가 `getUserMedia` 실패 시 `getMediaPermissionMessageFromError`로 메시지를 만들어 `permErr`에 저장, 미리보기 자리에 generic 안내("주소창 좌측 자물쇠 → 권한 허용") + `[다시 시도]` 버튼을 보여준다.
- **문제 1**: 한 번 거부(Block)하면 브라우저가 `getUserMedia` 재호출에 재팝업을 안 띄우므로 `[다시 시도]`는 설정을 바꾸기 전엔 헛돈다.
- **문제 2**: 안내가 generic이라 Safari(설정→웹사이트)·Firefox(권한 아이콘)와 실제 단계가 안 맞는다.
- 거부(NotAllowedError)와 기기없음(NotFoundError)을 구분하지 않고 같은 메시지 톤.

## 결정 사항 (브레인스토밍 합의)

1. **범위**: 강의 prejoin만(`LecturePrejoin`). 채팅 PiP·강의실 오버레이는 비목표.
2. **브라우저별 맞춤 안내**: Chromium(Chrome/Edge)·Safari·Firefox·기타(generic).
3. **자동 복구**: Permissions API 구독으로 'granted' 전환 시 자동 re-acquire.

## 신규 순수 헬퍼 (`apps/web/src/features/camera/lib/permission-guide.ts`)

```ts
export type GuideBrowser = 'chromium' | 'safari' | 'firefox' | 'other';
export interface PermissionUnblockGuide { browser: GuideBrowser; steps: string[]; }

/** userAgent → 카메라·마이크 차단 해제 단계(한국어). 데스크톱 중심 + 기타는 generic. */
export function getPermissionUnblockGuide(userAgent: string): PermissionUnblockGuide;
```
- **chromium**(Chrome/Edge; UA에 `Edg`/`Chrome` 포함, Safari 아님): ["주소창 왼쪽 자물쇠(또는 설정·튜너) 아이콘을 클릭", "카메라·마이크를 '허용'으로 변경", "페이지를 새로고침"]
- **safari**(UA에 `Safari` 포함 & `Chrome`/`Chromium`/`Edg` 미포함): ["Safari 메뉴 → 설정 → 웹사이트", "카메라·마이크에서 이 사이트를 '허용'으로 변경", "페이지를 새로고침"]
- **firefox**(UA에 `Firefox`): ["주소창 왼쪽 권한(말풍선/카메라) 아이콘을 클릭", "차단된 카메라·마이크의 'X'(차단 해제)를 클릭", "페이지를 새로고침"]
- **other**: ["브라우저 주소창의 권한/설정에서 이 사이트의 카메라·마이크 차단을 해제", "페이지를 새로고침"]
- 판정 순서: Edge(`Edg`)·Firefox·Chrome을 먼저, 그다음 Safari, 아니면 other. (Chrome UA에도 'Safari' 토큰이 있어 순서 중요.)
- **단위테스트**: 대표 UA 4종(Chrome/Edge/Safari/Firefox) + 빈 문자열 → 분기 검증.

## LecturePrejoin 변경

### 상태
- `permErr: string | null` → `permState: 'denied' | 'nodevice' | 'other' | null`로 교체(렌더 분기용).

### acquire catch 분류
```ts
} catch (err) {
  if (gen !== acquireGenRef.current) return;
  const name = (err as Error).name;
  setPermState(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'nodevice' : 'other');
}
```
(성공 경로 시작에서 `setPermState(null)`로 초기화.)

### 렌더 (미리보기 자리)
- `permState === 'denied'`: **권한 차단됨** 카드 — "카메라·마이크 권한이 차단되어 있습니다." + `getPermissionUnblockGuide(navigator.userAgent).steps`를 번호 목록으로 + "설정을 바꾸면 자동으로 적용됩니다(안 되면 새로고침)." + `[다시 시도]`(보조).
- `permState === 'nodevice'`: "카메라·마이크 장치를 찾을 수 없습니다. 연결 후 다시 시도해 주세요." + `[다시 시도]`.
- `permState === 'other'`: "카메라·마이크를 사용할 수 없습니다." + `[다시 시도]`.
- `null`: 기존 미리보기 + 마이크 레벨 + 기기 드롭다운.

### 자동 복구 (Permissions API 구독)
- 마운트 시: `navigator.permissions?.query({ name: 'camera' as PermissionName })`를 try/catch로 시도. 성공하면 `status.onchange`(또는 addEventListener('change')) 등록 → `status.state === 'granted'`가 되면 `acquireRef.current(현재 deviceId)` 호출(자동 미리보기 복구).
- Permissions API 미지원/throw(구형 Safari 등) → 조용히 skip(기존 `[다시 시도]` 폴백).
- cleanup: change 리스너 제거.
- 기존 세대 가드(acquireGenRef) 덕에 자동 re-acquire도 안전.

### 불변
- `[강의 참여]` 버튼은 모든 상태에서 활성(경고 후 입장 허용).
- 기기 인계(saveMediaSettings)·미리보기·마이크 레벨·스트림 누수 가드 그대로.

## 에러 처리

- Permissions API query reject/미지원 → skip(폴백). onchange 등록 실패 → skip.
- 자동 re-acquire도 실패하면 다시 catch에서 permState 갱신(루프 없음 — 사용자 액션/권한 변경 시에만 트리거).

## 테스트 (한계)

- **단위테스트**: `getPermissionUnblockGuide(ua)` 브라우저별 분기(앵커).
- Permissions API 구독·자동복구·UI 렌더는 DOM/브라우저 API라 단위테스트 표면 얇음 → typecheck/build + **운영 스모크**(권한 차단 상태로 강의 입장 → 브라우저별 단계 안내 표시 → 설정 허용 → 자동 복구).

## 파일 영향 요약

| 파일 | 변경 |
|---|---|
| `apps/web/.../camera/lib/permission-guide.ts` (신규) | `getPermissionUnblockGuide` 순수 헬퍼 |
| `apps/web/.../camera/lib/permission-guide.test.ts` (신규) | 단위테스트 |
| `apps/web/.../video/components/LecturePrejoin.tsx` | permState 분류 + denied 가이드 렌더 + Permissions API 자동복구 |

## 비목표 (YAGNI)

- 채팅 PiP·강의실 오버레이 안내(범위 prejoin만).
- 권한 요청 전 priming 카드.
- 모바일 OS 레벨 상세 단계(데스크톱 중심 + generic fallback).
- 마이크 단독 거부 별도 구독(camera 구독 + 통합 re-acquire로 커버).
