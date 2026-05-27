# 라운지(Lounge) 기능 비활성화 기록

> 작성일: 2026-05-26
> 사유: 라운지 기능 보류. 사용자 진입점을 주석처리해 UI에서 접근 불가하게 하되,
> 백엔드·컴포넌트는 추후 복귀 대비 **보존**한다.
> 검색 마커: `[LOUNGE-DISABLED 2026-05-26]` — 코드에서 `grep -rn "LOUNGE-DISABLED"`로 일괄 추적 가능.

## 방침

기존 web 라운지 라우트가 이미 확립한 패턴을 따른다 — **진입점만 제거, 컴포넌트/백엔드는 보존.**
전체 라운지 코드(62+ 파일)를 주석처리하지 않는다(import 연쇄로 빌드 붕괴 + 비가역).

## 비활성화한 진입점 (주석처리)

| # | 파일 | 위치 | 내용 | 재활성화 |
|---|------|------|------|----------|
| 1 | `apps/web/src/components/ui/ClassSettingsModal/_lib.ts` | `TAB_IDS` 배열 | `'lounge'` 제거 | 배열 끝에 `'lounge'` 복원 |
| 2 | `apps/web/src/components/ui/ClassSettingsModal/_lib.ts` | `TAB_LABELS` | `lounge: '라운지'` 주석 | 주석 해제 |
| 3 | `apps/web/src/components/ui/ClassSettingsModal.tsx` | import | `LoungeTab` import 주석 | 주석 해제 |
| 4 | `apps/web/src/components/ui/ClassSettingsModal.tsx` | 탭 렌더 | `{tab === 'lounge' && <LoungeTab/>}` 주석 | 주석 해제 |
| 5 | `apps/admin/src/components/AdminSidebar.tsx` | import | `MessageSquare` 주석(라운지 nav 전용) | 주석 해제 |
| 6 | `apps/admin/src/components/AdminSidebar.tsx` | `NAV_ITEMS` | `라운지 채팅` nav 엔트리 주석 | 주석 해제 + #5 복원 |

> 위 4·6번을 복원하면 #1/#3/#5도 함께 복원해야 타입·import 정합이 맞는다.

## 이미 비활성화돼 있던 것 (이번 작업 이전)

- `apps/web/src/app/(app)/c/[classId]/lounge/page.tsx`
  — 라운지 페이지는 이미 `permanentRedirect`로 `/c/{classId}/chat`(308) 리다이렉트. 진입점 제거 완료.
  `tab-from-pathname.ts`도 `/lounge`를 chat으로 fallback 처리.

## 보존(미수정) — 추후 복귀 대비

다음은 라운지 관련이지만 **사용자에게 노출되지 않으므로 그대로 둔다**(무해, 비활성 시 no-op):

- **web 컴포넌트**: `apps/web/src/features/lounge/**` (LoungeRoom/Panel/Viewport/Control 등 전체)
- **web API 라우트**: `apps/web/src/app/api/v1/.../lounge-*` (map/config/roster/chat/position/audit), `users/me/lounge-profile`, `livekit/lounge`
- **admin 라운지 채팅 페이지**: `apps/admin/src/app/lounge-chat/page.tsx` — nav 링크 제거로 UI 접근 불가(직접 URL만 가능). 페이지 코드 자체는 보존.
- **admin API**: `apps/admin/src/app/api/v1/admin/lounge-chat/**`
- **백엔드 스케줄러**: `apps/api/src/scheduler/lounge-chat-cleanup.ts`, `lounge-metrics-poll.ts` (라운지 미사용 시 처리 대상 0건)
- **공유 권한**: `packages/shared/src/permissions/lounge-powers.ts`
- **LiveKit webhook 룸 파싱**: `kind: 'lounge'` 분기 (룸 생성 안 되면 도달 안 함)
- **활동 리포트·모니터링의 '라운지' 라벨**: 활동 데이터 종류(DwellType.LOUNGE) 표기 — 기능 진입점이 아니라 분석 라벨이므로 유지. 제거 시 리포트가 깨진다.

## 검증

- `pnpm --filter @campfire/web --filter @campfire/admin typecheck` → 통과 (2026-05-26)

## 재활성화 절차 요약

1. 위 표의 6개 주석 해제(#1·#2·#3·#4·#5·#6).
2. `apps/web/.../lounge/page.tsx`의 `permanentRedirect` 제거 후 원래 LoungeRoom 렌더 복원.
3. `tab-from-pathname.ts`의 lounge fallback 재검토.
4. typecheck + lint 통과 확인.
