# 활동 리포트 멤버 상세 보기 (Phase 3.1) 디자인

> Phase 3 활동 리포트 탭의 멤버 행을 click → expand → 일별 활동 / 전체 채널 / 비디오 세션 list 노출. Phase 2 "수강생 현황" 탭 detail 패턴을 Phase 3 report 탭에 마저 적용.

**작성일:** 2026-05-12
**상태:** Phase 3 누락 보완 — brainstorming 때 missed
**선행:** Phase 3 (PR #225) 운영 적용 완료
**관련:** Phase 2 (PR #222) 멤버 카드 expand 패턴 재사용

---

## 1. 배경

- Phase 2: "수강생 현황" 탭에서 멤버 카드 click → 오늘 채널별 dwell expand
- Phase 3: "활동 리포트" 탭은 flat 5-metric 테이블로 끝남 — 멤버 detail view 누락
- 사용자 요구: 멤버 상세 활동내역 (펼치면 보임) — Phase 3 brainstorm에서 누락된 요구사항

## 2. 결정

| 항목 | 결정 |
|---|---|
| UI 패턴 | 멤버 행 click → 같은 행 아래 expand 패널 (한 번에 1명) |
| Detail 데이터 | 일별 breakdown + 전체 채널 + 비디오 세션 list |
| 시각화 | CSS 막대로 일별 활동 분포 (라이브러리 도입 X — Phase 4 차트와 분리) |
| 비디오 세션 list | 최근 10개 + "더 보기" 없음 (over-build) |
| Endpoint | 신규 `/api/v1/classes/[id]/activity/report/members/[userId]/detail?start=&end=` (lazy fetch) |
| Range | 부모 report 탭과 동일 (state 공유) |

## 3. 데이터 모델

신규 DB 변경 없음. 기존 4 테이블 활용:
- activity_sessions (일별 활동 ms — `DATE_TRUNC` 또는 `DATE(... AT TIME ZONE 'Asia/Seoul')`로 일별 그룹)
- messages (일별 count)
- audit_logs (비디오 세션 페어)
- channel_dwell_sessions (전체 채널)
- attendance (일별 출석 여부)

## 4. API

`GET /api/v1/classes/{classId}/activity/report/members/{userId}/detail?start=&end=`

권한: management+ 또는 ADMIN.

응답:
```ts
{
  data: {
    range: { start, end, totalDays };
    daily: [
      { date: 'YYYY-MM-DD', activityMs, messageCount, videoMs, attended: boolean }
    ];  // 기간 내 모든 날 (활동 0인 날도 포함)
    channels: [
      { channelId, channelName, dwellMs, messageCount }
    ];  // 전체, dwellMs desc
    videoSessions: [
      { startedAt: ISO, durationMs }
    ];  // 최근 10개, startedAt desc
  }
}
```

## 5. UI

ReportTable 변경:
- 행 click → toggle expand (행 아래 panel)
- 한 번에 1명 (Phase 2 패턴)
- 정렬·CSV는 영향 없음 — 헤더 click은 정렬 유지

Expand panel 구성:
- **일별 활동 분포**: 가로 막대 list (max value 기준 width %), date + activity duration 표시
- **채널별 활동**: 테이블 (channelName / dwellMs / messageCount)
- **비디오 세션**: list (시작 시각 KST + 시간)

## 6. 작업 분량

8개 task — Phase 3와 유사한 패턴.

## 7. 산출물

- `packages/shared/src/contracts/index.ts` — MemberActivityDetailDto + Daily/Channel/VideoSession sub types
- `apps/web/src/app/api/v1/classes/[classId]/activity/report/members/[userId]/detail/route.ts` — GET endpoint
- `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/MemberDetailPanel.tsx` — 신규 expand 패널
- `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/ReportTable.tsx` — 행 click + expand 통합
- `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab.tsx` — fetch 로직 (lazy detail map)
- `_lib.ts` — 막대 width 계산 + 비디오 세션 시각 포맷 helper + 테스트
