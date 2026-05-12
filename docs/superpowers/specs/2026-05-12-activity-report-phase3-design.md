# 활동 리포트 Phase 3 디자인

> TA·매니저가 클래스 설정 모달에서 7일/30일/90일/사용자 정의 기간의 누적 활동 통계를 5개 메트릭으로 확인하고 CSV로 export할 수 있게 한다. On-demand 집계 (rollup 테이블 없음).

**작성일:** 2026-05-12
**작성자:** Claude (재헌과의 brainstorming session 기반)
**상태:** spec 작성 완료, 사용자 리뷰 대기
**선행:** Phase 1 (PR #221) + Phase 2 (PR #222) 운영 적용 완료
**관련 phase:** Task #123 (Phase 1, ✅) → #124 (Phase 2, ✅) → **#125 (이 문서)** → #126 (Phase 4)

---

## 1. 배경 & 목적

### 현재 상황
- Phase 1: 실시간 현재 상태 + 오늘 누적 (TA가 "지금 누가 활동 중인가" 확인)
- Phase 2: 채널별 머문 시간 (TA가 "이 학생이 어디서 시간 보냈나" 확인)
- 누적 통계 + 기간별 분석 부재 — "이번 주 활발한 학생", "지난 30일 활동 추이" 같은 질문에 답 못 함
- 비디오 참여/메시지 활동량 등 기존 DB 데이터 활용 안 됨

### 목적
1. **기간별 활동 리포트** — 7일/30일/90일/사용자 정의 기간의 멤버별 5개 메트릭
2. **CSV export** — 외부 도구로 가져가 추가 분석
3. **기존 데이터 활용** — ActivitySession + ChannelDwellSession + messages + audit_logs(VIDEO_JOIN/LEAVE) + attendance
4. **간단한 아키텍처** — rollup 테이블 없이 on-demand 집계. 운영 부하 보고 Phase 4에서 rollup 도입 검토

### Non-goals
- 개인정보 처리방침 업데이트 (이번 phase 범위 외 — 별도 처리)
- 트렌드 차트, 시각화 (Phase 4)
- 참여도 낮은 학생 자동 알림 (Phase 4)
- 멀티 클래스 비교 (Phase 4 또는 admin 통합 후속)
- Daily rollup 테이블 + cron 파이프라인 (Phase 4 부하 확인 후 도입)

---

## 2. 결정 사항 (brainstorm 합의)

| # | 결정 항목 | 결정 |
|---|---|---|
| 1 | UI 위치 | **클래스 설정 모달 새 탭 "활동 리포트"** (9번째). Phase 1/2 패턴 |
| 2 | 권한 | management+ 또는 ADMIN (Phase 1과 동일) |
| 3 | 메트릭 | **5개**: 활동 시간 / 메시지 수 / 비디오 시간 / 채널 dwell top 3 / 출석률 |
| 4 | 집계 방식 | **On-demand** (raw 테이블 SUM/COUNT, rollup 없음) |
| 5 | 기간 | **Preset 3개 (7일/30일/90일) + 사용자 정의 date range picker** |
| 6 | CSV export | 현재 화면 데이터 → 클라이언트 측 CSV 변환 + BOM 포함 |
| 7 | 개인정보 처리 | **skip** (이번 phase 범위 외) |
| 8 | 비디오 시간 데이터 출처 | `audit_logs` (action `VIDEO_JOIN` ↔ `VIDEO_LEAVE` 쌍, target=`class-{classId}`) |
| 9 | 메시지 작성 데이터 출처 | `messages` 테이블 (deletedAt IS NULL) |
| 10 | 출석률 정의 | `attendance` 테이블의 본 클래스 row 중 (joined_at 있음) 일 수 / 전체 기간 일 수 |
| 11 | 채널 dwell top 3 | `channel_dwell_sessions` userId×classId 그룹, durationMs 내림차순 top 3 |

---

## 3. 아키텍처 개요

```
┌─ [web UI] ClassSettingsModal new tab "활동 리포트"
│  ├── 기간 선택: [7일] [30일] [90일] [사용자 정의 ▾]
│  ├── 사용자 정의: date range picker (시작일 ~ 종료일)
│  ├── 멤버 그리드: 멤버 × 5 메트릭 컬럼
│  └── [CSV 다운로드] 버튼
│
├─ [web API] GET /api/v1/classes/[classId]/activity/report?start=YYYY-MM-DD&end=YYYY-MM-DD
│  └── 5개 메트릭 on-demand 집계 (5개 병렬 쿼리)
│
└─ [DB queries — 모두 기존 테이블 활용. 신규 테이블/마이그레이션 없음.]
   ├── ActivitySession: SUM(durationMs + open세션 보정) WHERE userId+classId+startedAt range
   ├── messages: COUNT(*) WHERE userId in members + channel.classId + createdAt range + deletedAt IS NULL
   ├── audit_logs: VIDEO_JOIN/LEAVE 페어링 → SUM(left - joined) WHERE target='class-{classId}' + range
   ├── channel_dwell_sessions: SUM(durationMs) GROUP BY userId, channelId, ORDER BY duration DESC, LIMIT 3 per user
   └── attendance: COUNT(DISTINCT date) WHERE classId + userId + joined_at range
```

**신규 파일 0개의 DB 마이그레이션** — 모두 기존 테이블 활용.

---

## 4. 데이터 모델

신규 prisma model 없음. 기존 테이블 5개 활용:
- `activity_sessions` (Phase 1)
- `channel_dwell_sessions` (Phase 2)
- `messages`
- `audit_logs` (action 컬럼으로 VIDEO_JOIN/VIDEO_LEAVE 필터)
- `attendance`

---

## 5. 메트릭 정의 + 쿼리 로직

### 5.1 활동 시간 (activityMs)

```sql
SELECT user_id, SUM(
  CASE WHEN ended_at IS NULL
    THEN EXTRACT(EPOCH FROM (NOW() - started_at)) * 1000
    ELSE duration_ms
  END
)::bigint AS active_ms
FROM activity_sessions
WHERE class_id = $classId
  AND started_at >= $start
  AND started_at < $end
GROUP BY user_id;
```

기간 내 시작된 세션이 기준. 열린 세션 (ended_at=null)은 NOW까지로 보간. duration_ms는 close된 row만 정확하므로 분기 처리.

### 5.2 메시지 수 (messageCount)

```sql
SELECT m.user_id, COUNT(*)::int AS message_count
FROM messages m
JOIN channels c ON c.id = m.channel_id
WHERE c.class_id = $classId
  AND m.created_at >= $start
  AND m.created_at < $end
  AND m.deleted_at IS NULL
GROUP BY m.user_id;
```

채널을 통해 클래스 필터. soft-deleted 메시지는 제외.

### 5.3 비디오 시간 (videoMs)

```sql
WITH events AS (
  SELECT user_id, action, created_at,
         LAG(action) OVER (PARTITION BY user_id ORDER BY created_at) AS prev_action,
         LAG(created_at) OVER (PARTITION BY user_id ORDER BY created_at) AS prev_at
  FROM audit_logs
  WHERE target = 'class-' || $classId
    AND action IN ('VIDEO_JOIN', 'VIDEO_LEAVE')
    AND user_id IS NOT NULL
    AND created_at >= $start
    AND created_at < $end
)
SELECT user_id, SUM(EXTRACT(EPOCH FROM (created_at - prev_at)) * 1000)::bigint AS video_ms
FROM events
WHERE action = 'VIDEO_LEAVE' AND prev_action = 'VIDEO_JOIN'
GROUP BY user_id;
```

LAG 윈도우로 JOIN→LEAVE 페어를 찾아 차이를 합산. JOIN 없이 LEAVE만 또는 페어 안 맞으면 무시 (수용 가능한 부정확성).

### 5.4 채널 dwell top 3 (topChannels)

```sql
WITH per_user_channel AS (
  SELECT user_id, channel_id, SUM(duration_ms) AS dwell_ms
  FROM channel_dwell_sessions
  WHERE class_id = $classId
    AND started_at >= $start
    AND started_at < $end
    AND ended_at IS NOT NULL  -- 닫힌 세션만 집계 (간단화)
  GROUP BY user_id, channel_id
),
ranked AS (
  SELECT user_id, channel_id, dwell_ms,
         ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY dwell_ms DESC) AS rn
  FROM per_user_channel
)
SELECT r.user_id, r.channel_id, c.name AS channel_name, r.dwell_ms
FROM ranked r
JOIN channels c ON c.id = r.channel_id
WHERE r.rn <= 3;
```

ROW_NUMBER로 각 사용자의 top 3만 추출. 열린 세션은 5.1과 다르게 제외 — Phase 1 endpoint와 동일 처리 (정확성 trade-off).

### 5.5 출석률 (attendanceRate)

```sql
SELECT user_id, COUNT(DISTINCT DATE(joined_at AT TIME ZONE 'Asia/Seoul'))::int AS attended_days
FROM attendance
WHERE class_id = $classId
  AND user_id IN ($enrolledUserIds)
  AND joined_at >= $start
  AND joined_at < $end
GROUP BY user_id;
```

응답에서 `attendanceRate = attended_days / totalDays` 계산. totalDays = `end - start` 일 수 (UI 표시도 단순).

### 5.6 enrolled 멤버 baseline

각 클래스의 모든 enrollment을 baseline으로. 위 5개 메트릭은 LEFT JOIN으로 합쳐 0 또는 null로 표시 가능. 즉 enrolled지만 활동 0인 사용자도 행으로 나옴 (TA가 미참여자 식별 가능).

---

## 6. API

### 신규 endpoint

`GET /api/v1/classes/{classId}/activity/report?start=YYYY-MM-DD&end=YYYY-MM-DD`

**Query params:**
- `start`: 시작일 (KST). 미지정 시 7일 전 (default 7일 preset).
- `end`: 종료일 (KST, exclusive). 미지정 시 내일 (오늘 포함).
- 기간 제한: 최대 1년 (370일). 초과 시 400.

**Auth:** management+ 또는 ADMIN (Phase 1과 동일).

**응답:**
```ts
{
  data: {
    range: { start: string; end: string; totalDays: number };  // ISO 날짜
    members: [
      {
        userId: string;
        name: string;
        avatarUrl: string | null;
        role: ClassRole;
        activityMs: number;
        messageCount: number;
        videoMs: number;
        topChannels: { channelId: string; channelName: string; dwellMs: number }[];  // 최대 3개
        attendedDays: number;
      },
      ...
    ];
  }
}
```

**TypeScript contract**: `packages/shared/src/contracts/index.ts`에 `ActivityReportMemberDto`, `ActivityReportResponseDto` 추가.

### 정렬
- 멤버 정렬: 권한 역할(INSTRUCTOR > ASSISTANT > MANAGER > MENTOR > STUDENT) → 같은 역할 내 이름 가나다순
- 클라이언트가 sortable 컬럼 (메트릭 클릭 시 desc 정렬)으로 재정렬 가능

---

## 7. UI 변경

### 신규 컴포넌트
- `ClassActivityReportTab.tsx` — main tab container
- `ClassActivityReportTab/_lib.ts` — CSV 변환, 메트릭 포맷, 기간 helpers + 단위 테스트
- `ClassActivityReportTab/RangeSelector.tsx` — 7일/30일/90일 + 사용자 정의 date picker

### Layout
```
┌─────────────────────────────────────────────────────────┐
│ 활동 리포트                                              │
│ ────────────────────                                    │
│ [지난 7일] [지난 30일] [지난 90일] [사용자 정의 ▾]      │
│ (사용자 정의 선택 시) [📅 2026-05-01] ~ [📅 2026-05-12] │
│                                                          │
│                                       [CSV 다운로드] 📥 │
│ ──────────────────────────────────────────────────────  │
│ 이름            활동시간  메시지  비디오  주요채널  출석│
│ 김강사 (강사)   5h 22m   34     2h 15m  #공지   7/7   │
│ 이조교 (조교)   3h 14m   12     1h 02m  #일반   6/7   │
│ 김학생 (학생)   2h 45m   28     0       #프로젝 5/7   │
│ ...                                                      │
└─────────────────────────────────────────────────────────┘
```

### State
```ts
type Preset = '7d' | '30d' | '90d' | 'custom';

const [preset, setPreset] = useState<Preset>('7d');
const [customStart, setCustomStart] = useState<string>(...);  // YYYY-MM-DD
const [customEnd, setCustomEnd] = useState<string>(...);
const [data, setData] = useState<ActivityReportResponseDto | null | 'loading' | 'error'>(null);
const [sortKey, setSortKey] = useState<'activity'|'message'|'video'|'attendance'|'role'>('role');
```

### Date Picker
- 네이티브 `<input type="date" />` 사용 (외부 라이브러리 불요)
- 시작일 ≤ 종료일 validation (클라이언트)
- 종료일은 오늘까지 (미래 disabled)
- 기간 최대 370일 (서버 검증)

### CSV 다운로드
- 클라이언트 측 변환 (CSV 라이브러리 불요 — 수동 string 조립)
- 한글 깨짐 방지 BOM 포함 (`﻿` prefix)
- 컬럼: 이름 / 역할 / 활동시간(분) / 메시지수 / 비디오시간(분) / top1 채널 / top1 시간(분) / top2 채널 / top2 시간(분) / top3 채널 / top3 시간(분) / 출석일수 / 전체일수
- 파일명: `{className}-activity-report-{start}-{end}.csv`

### CSV 코드 스케치 (`_lib.ts`)
```ts
export function toCsv(report: ActivityReportResponseDto, className: string): { content: string; filename: string } {
  const header = ['이름', '역할', '활동시간(분)', '메시지수', '비디오시간(분)', '채널1', '채널1시간(분)', '채널2', '채널2시간(분)', '채널3', '채널3시간(분)', '출석일수', '전체일수'];
  const rows = report.data.members.map((m) => [
    m.name,
    m.role,
    Math.round(m.activityMs / 60000).toString(),
    m.messageCount.toString(),
    Math.round(m.videoMs / 60000).toString(),
    m.topChannels[0]?.channelName ?? '',
    m.topChannels[0] ? Math.round(m.topChannels[0].dwellMs / 60000).toString() : '',
    m.topChannels[1]?.channelName ?? '',
    m.topChannels[1] ? Math.round(m.topChannels[1].dwellMs / 60000).toString() : '',
    m.topChannels[2]?.channelName ?? '',
    m.topChannels[2] ? Math.round(m.topChannels[2].dwellMs / 60000).toString() : '',
    m.attendedDays.toString(),
    report.data.range.totalDays.toString(),
  ]);
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const content = '﻿' + [header, ...rows].map((r) => r.map(escape).join(',')).join('\n');
  const filename = `${className}-activity-report-${report.data.range.start}-${report.data.range.end}.csv`;
  return { content, filename };
}
```

### 정렬 헤더
- 컬럼 헤더 클릭 → 해당 메트릭 desc 정렬. 다시 클릭 → asc.
- 기본 정렬: 역할별 가나다순.

---

## 8. Edge cases & 안전장치

| 상황 | 처리 |
|---|---|
| 기간 0일 (start = end) | 메트릭 모두 0, 응답 정상. UI에 "기간을 선택하세요" 안내 |
| 기간 1년 초과 | 400 BAD_REQUEST. UI에서 사용자 정의 input 검증 |
| start > end | 400. UI 검증 + disabled button |
| 비디오 audit log 페어 깨짐 (JOIN 없이 LEAVE만) | LAG 쿼리에서 자동 제외. 정확도 trade-off 수용 |
| 채널/사용자 deleted | LEFT JOIN으로 baseline에 안 잡힘. activity_sessions만 남으면 user JOIN 실패 → null. UI에서 "(삭제됨)" 표시. 단순화: deleted 사용자는 응답에서 제외 |
| 멤버 수 100+ (스크롤) | UI virtualization은 over-build. 100명 row는 그냥 렌더 (Phase 1/2 그리드 패턴) |
| CSV 파일명에 한글/특수문자 | className의 / \ : * ? " < > | 등 file system 위험 문자 → underscore 치환 |
| 동시 여러 사용자 같은 리포트 fetch | DB 부하 — 인덱스 + LIMIT으로 제어. 1년치도 인덱스 있으면 100ms 미만 추정 |
| INVISIBLE 사용자 | report API는 management+가 보는 권한 영역. INVISIBLE 사용자도 데이터에 포함 (Phase 1 dashboard는 응답에서 INVISIBLE을 offline 매핑했으나 report에선 그대로 노출 — 분석 목적) |
| 미래 날짜 입력 | UI: 종료일 max=오늘. 서버: end > now + 1day면 400 |

---

## 9. 테스트 전략

### Unit 테스트
- `_lib.ts`:
  - `toCsv` 변환 — header + row 정확성, BOM 포함, escape 처리
  - 기간 계산 (preset → start/end), validation
- API endpoint:
  - 401/403 권한
  - 기간 검증 (1년 초과, start>end, 미래)
  - 5개 메트릭 응답 구조
  - 멤버 baseline + LEFT JOIN (활동 0인 멤버도 응답에 포함)

### 통합 테스트 (수동, 운영 배포 후)
- 본인 계정 활동 30일 누적 → 리포트에 본인 row 정확히 나타남
- 메시지 작성 → messageCount 증가
- 비디오 참여 → videoMs 증가 (JOIN/LEAVE 쌍)
- CSV 다운로드 → Excel에서 한글 정상 표시
- 7일 → 30일 → 90일 → 사용자 정의 전환 → 모두 정상 응답

---

## 10. 다음 phase 연결점

- **Phase 4 (분석 dashboard + 알림)**: 트렌드 차트 (line graph 활동 시간 추이), 참여도 낮은 학생 자동 식별 (예: 7일 활동 < 1시간), TA 알림
- **Phase 4 대안**: 운영 부하 측정 후 daily rollup 도입 가능 — Phase 3 endpoint를 daily_user_stats 조회로 전환. 데이터 모델만 바뀌고 API 응답 형태는 동일 (호환)

---

## 11. 산출물

- `packages/shared/src/contracts/index.ts` — ActivityReportMemberDto, ActivityReportResponseDto 추가
- `apps/web/src/app/api/v1/classes/[classId]/activity/report/route.ts` — GET endpoint
- `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab.tsx` — main tab
- `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/_lib.ts` — CSV + 기간 + 포맷 helpers + 단위 테스트
- `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/RangeSelector.tsx` — 기간 선택 UI
- `apps/web/src/components/ui/ClassSettingsModal/_lib.ts` — TAB_IDS 확장 (9탭)
- `apps/web/src/components/ui/ClassSettingsModal.tsx` — 'report' 탭 wire

---

## 12. 검증 기준 (Definition of Done)

- `pnpm verify` exit 0
- 단위 테스트 모두 pass
- 운영 배포 후:
  - 클래스 설정 모달에 "활동 리포트" 탭 (9번째) 정상 노출
  - 7일/30일/90일/사용자 정의 preset 전환 → 응답 정상
  - 멤버 5개 메트릭 표시 (활동 0인 사용자도 row 0으로 나타남)
  - CSV 다운로드 → Excel 열기 한글 정상
  - DB 직접 검증: 일부 메트릭(메시지 수, 출석일수) raw 쿼리와 일치
