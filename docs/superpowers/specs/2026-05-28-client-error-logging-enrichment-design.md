# 클라이언트 에러 로그 상세 수집 강화 — 설계

- 작성일: 2026-05-28
- 상태: 설계 합의 완료, 구현 대기
- 브랜치: `feat/client-error-logging-enrichment`

## 배경 / 문제

현재 클라이언트 로그 시스템(`ClientLog` 테이블 + 어드민 "클라이언트 로그" 페이지)은
**사실상 대부분의 사용자 에러를 수집하지 못한다.**

- 수집 지점이 코드에 **수동으로 박힌 3곳뿐**: VideoRoom(연결 끊김/미디어 오류/품질),
  useSocket(소켓 비정상 끊김). `source`가 `video|voice|socket|media` 4종으로 고정.
- **실제 JS 크래시는 미수집**: React 에러 바운더리(`error.tsx`)·`window 'error'`·
  `unhandledrejection`은 `console.error`만 하고 서버로 보내지 않음. "흰 화면", 렌더 크래시,
  미처리 예외가 어드민에 전혀 남지 않는다.
- **진단 필드 빈약**: 저장 필드가 `userId/level/source/message(≤500)/context/createdAt`뿐.
  스택·발생 경로·브라우저·앱 버전이 없어 어드민에서 "어디서/왜"를 알 수 없다.

목표: **실제 사용자가 겪는 문제를 어드민만 봐도 파악**할 수 있게 — (1) 미수집 에러 자동 포착,
(2) 각 로그에 진단 데이터 보강, (3) 어드민 상세 드릴다운.

## 결정 사항 (합의됨)

1. **범위**: 자동 포착 + 상세 보강 둘 다. (어드민 그룹핑/집계는 범위 밖)
2. **심화 데이터**: 브레드크럼 + 디바이스/네트워크 상태 + 콘솔 히스토리 전부 수집.
3. **어드민 표시**: 상세 드릴다운 패널 (목록은 핵심 컬럼, 행 클릭 시 전체 펼침).
4. **저장 방식**: 하이브리드 — 필터 핵심 필드는 구조화 컬럼, 가변 데이터는 `diagnostics` JSON.
5. **React 상세**: `error.tsx` 방식 (digest+stack+경로). componentStack 위한 class
   ErrorBoundary는 추가하지 않음.

## 아키텍처

세 영역(apps/web 수집·API, prisma 모델, apps/admin 표시)에 걸친 변경. 컴포넌트별 책임:

```
[브라우저]
  window error / unhandledrejection ─┐
  React error.tsx / global-error.tsx ─┤
  기존 video/voice/socket instrumentation ─┤
                                            ├─→ clientLog.error/warn/info(source, msg, ctx)
  breadcrumb 링버퍼 (route 변경·로그 이벤트) ─┤      │
  console 링버퍼 (console.error/warn 패치) ──┘      │ 자동 부착: pathname·appVersion·
                                                    │ browser/os·device·network·breadcrumbs·
                                                    │ console·fingerprint + PII 레닥션
                                                    ▼
                                  POST /api/v1/client-log (검증·rate limit·dedup)
                                                    ▼
                                        prisma.clientLog.create (확장 모델)
[어드민]
  GET /admin/api/v1/admin/client-log (필터: 레벨·소스·사용자·날짜·경로·브라우저·앱버전)
                                                    ▼
                          목록(핵심 컬럼) + 행 클릭 → 상세 드릴다운 패널
```

## 1. 데이터 모델 — `prisma/schema.prisma` `ClientLog` 확장

additive 마이그레이션(nullable 컬럼 추가 + `message` 폭 확장 + 인덱스 추가). 무손실.

```prisma
model ClientLog {
  id           String   @id @default(uuid())
  userId       String?  @map("user_id")
  level        String   // 'error' | 'warn' | 'info'
  source       String   // video|voice|socket|media + runtime|promise|react|network
  message      String   @db.VarChar(1000)        // 500 → 1000

  // 신규 구조화 컬럼 (필터/인덱스용)
  pathname     String?                            // 발생 경로 (쿼리스트링 제거)
  fingerprint  String?                            // source+정규화메시지+top프레임 해시
  appVersion   String?  @map("app_version")       // 빌드 SHA 또는 버전
  browser      String?                            // UA 파싱 결과 "Chrome 120"
  os           String?                            // UA 파싱 결과 "macOS 14"

  // 신규 가변/대용량
  stack        String?  @db.Text                  // 에러 스택
  diagnostics  Json?                              // componentStack·breadcrumbs[]·device·network·console[]·rawUA

  context      Json?                              // 기존 유지 (수동 instrumentation context)
  createdAt    DateTime @default(now()) @map("created_at")

  user User? @relation(fields: [userId], references: [id])

  @@index([createdAt(sort: Desc)])
  @@index([userId])
  @@index([source])
  @@index([pathname])
  @@index([fingerprint])
  @@map("client_logs")
}
```

`diagnostics` JSON 스키마(클라이언트가 채움):
```ts
{
  componentStack?: string;        // error.tsx에선 비어있을 수 있음
  digest?: string;                // Next.js error digest
  breadcrumbs?: { t: number; type: 'navigation'|'log'; label: string; data?: object }[];
  device?: { viewport: [number,number]; screen: [number,number] };
  network?: { online: boolean; effectiveType?: string };
  console?: { t: number; level: 'error'|'warn'; message: string }[];
  rawUA?: string;
}
```

## 2. 클라이언트 수집 — apps/web

### 2a. `lib/client-logger.ts` 확장
모든 `push()`에 자동으로 부착:
- `pathname` = `window.location.pathname` (쿼리/해시 제거).
- `appVersion` = 빌드 타임 env(`NEXT_PUBLIC_APP_VERSION`, 없으면 커밋 SHA 주입; 구현 시 기존
  빌드 메타 확인 후 결정).
- `browser`/`os` = 경량 UA 파싱(외부 의존성 없이 정규식 수준). `rawUA`는 diagnostics에 보존.
- `device`(viewport·screen)·`network`(onLine·`navigator.connection?.effectiveType`).
- `breadcrumbs`·`console` = 링버퍼 스냅샷.
- `fingerprint` = `hash(source + 정규화 message + top stack frame)`.
- 길이 cap: message ≤1000, stack ≤4000, breadcrumbs ≤20, console ≤10.

### 2b. 글로벌 핸들러 — `<ClientDiagnostics/>` (루트 1회 마운트)
- `window.addEventListener('error', e => clientLog.error('runtime', e.message, { stack: e.error?.stack }))`
- `window.addEventListener('unhandledrejection', e => clientLog.error('promise', reasonMsg, { stack }))`
- 마운트 위치: 루트 providers 클라이언트 컴포넌트(구현 시 기존 provider 트리 확인).

### 2c. React 에러 바운더리
- `app/error.tsx`, `app/(app)/error.tsx`, 신규 `app/global-error.tsx`에서
  `clientLog.error('react', error.message, { stack: error.stack, digest: error.digest })`.
- componentStack은 App Router error.tsx가 제공하지 않으므로 생략(합의됨).

### 2d. breadcrumb 링버퍼 — `lib/breadcrumbs.ts`
- 최근 ~20개. 기록 대상: 라우트 변경(pathname 변화), clientLog 이벤트(warn/info도 crumb).
- 클릭/입력 등 세밀한 사용자 행동은 노이즈·PII 위험으로 제외.

### 2e. console 링버퍼
- `console.error`/`console.warn`을 패치해 최근 ~10개를 버퍼에 적재 후 원본 호출.
- 재귀 가드(패치 내부에서 clientLog 호출 금지).

### 2f. 볼륨 제어
- 기존 5초 level+source+message dedup **유지**(기존 video/voice 동작 회귀 방지).
- **추가**: 자동 포착(runtime/promise)은 렌더 루프 폭주 대비 동일 fingerprint 30초 내 drop.
- 기존 30/min/user rate limit 유지.
- fingerprint는 그룹핑(향후)·dedup 양쪽에 사용하되 저장은 항상.

### 2g. PII 레닥션 확장
- 기존 email/phone 정규식을 message·stack·breadcrumbs·console·pathname(쿼리스트링 제거)에 적용.

## 3. 수집 API — `apps/web/src/app/api/v1/client-log/route.ts`
- 페이로드 스키마에 `pathname·stack·fingerprint·appVersion·browser·os·diagnostics` 추가.
- `VALID_SOURCES`에 `runtime·promise·react·network` 추가.
- 크기 검증: stack 길이, diagnostics 직렬화 크기 상한, 배열 길이.
- 신규 컬럼 + diagnostics 저장. (서버 측 2차 redaction은 선택 — 클라이언트 redaction이 1차)

## 4. 어드민 — apps/admin (상세 드릴다운)

### 4a. 목록 (`apps/admin/src/app/client-log/page.tsx`)
- 컬럼: 시간·레벨·소스·**경로(pathname)**·메시지·사용자. (raw context는 목록에서 제거)
- 필터: 기존(레벨·소스·사용자·날짜) + **경로·브라우저·앱버전** 추가.
- 행 클릭 → 상세 패널 토글.

### 4b. 상세 드릴다운 패널
- 표시: 전체 message·stack(포맷)·componentStack(있으면)·**breadcrumb 타임라인**·
  device/network·console 히스토리·browser/os/appVersion/rawUA·fingerprint·
  raw `context`+`diagnostics` JSON(fallback 트리 뷰, 기존 ContextCell 재사용).

### 4c. 어드민 API (`apps/admin/.../admin/client-log/route.ts`)
- select에 신규 필드 추가. 필터 파라미터 `pathname`(contains)·`browser`·`appVersion` 추가.

## 5. Review Gate

- **Prisma 마이그레이션**(nullable 컬럼 추가 + `message` VarChar 확장 + 인덱스 2개) = 금지영역.
  additive·무손실이며 **오너 승인 후** 진행. 마이그레이션 파일은 별도로 리뷰.

## 6. 범위 밖 (후속 권장)

- 어드민 그룹핑/집계 뷰(fingerprint는 저장만 하고 UI 미포함) — 추후 별도 작업.
- Redis 기반 분산 rate limit(다중 web 인스턴스) — 현재 in-memory 유지.
- **90일 retention cron** — row가 커지므로 중요도 ↑. 본 작업 직후 후속으로 권장.

## 7. 테스트

- 단위: fingerprint 해싱, PII 레닥션(신규 필드 포함), 링버퍼(breadcrumb/console), UA 파싱,
  API 페이로드 검증(accept/reject)·source 확장, 자동 포착 핸들러의 report-builder 함수.
- 컴포넌트: 어드민 상세 드릴다운 패널 렌더(필드 표시 확인).
- 회귀: 기존 client-log 경로(video/voice/socket) 정상 동작 유지.

## 성공 기준 (Definition of Done)

- 미처리 JS 예외·unhandledrejection·React 에러 바운더리 발생 시 어드민에 stack·경로·브라우저와
  함께 로그가 남는다.
- 어드민에서 행 클릭 시 breadcrumb 타임라인·디바이스/네트워크·콘솔 히스토리를 한 화면에서 본다.
- 경로·브라우저·앱버전으로 필터링된다.
- `pnpm verify` 통과 + 신규 코드 단위 테스트 동행 + PII 비노출.
