# 사이드바 클래스 헤더 — 로고 + 홈 버튼

**날짜**: 2026-05-28
**상태**: 승인됨 (오너)
**브랜치**: `feat/sidebar-class-header`

## 목표

사이드바 상단의 클래스 셀렉트 좌·우에 두 컴포넌트를 추가한다.

- **좌측 로고**: 클래스 설정에서 등록한 이미지를 여백 있는 정사각형으로 노출.
- **우측 홈 버튼**: 집 아이콘 버튼. 클릭 시 클래스 설정에서 지정한 URL을 새 창으로 연다.

부수적으로 클래스 설정의 **텍스트형 로고 기능을 제거**(이미지 전용)하고, **홈페이지 URL 입력 필드**를 추가한다.

## 결정 사항 (오너 합의)

1. 로고 모드: **이미지 전용** — 클래스 설정에서 `기본(플랫폼)`·`텍스트` 모드 선택 UI 제거, 이미지 업로더만 남김.
2. 로고 폴백: 클래스에 로고 이미지가 없으면 **셀렉트 좌측에 아무것도 표시하지 않음**(DOM 미렌더). 플랫폼 폴백을 타지 않는다.
3. 홈 버튼: `homepageUrl` 미지정 시 **버튼 숨김**.
4. 기존 데이터: `brandingText` 컬럼은 **유지**(비파괴). 기존 `text` 모드 클래스는 사이드바 로고에서 미렌더로 폴백된다.
5. URL 검증: `http`·`https` 모두 허용.

## 레이아웃

`SidebarShell`의 `top` 영역(현재 `ClassDropdown` 단독)을 가로 행으로 재구성한다. 높이는 기존 `ClassDropdown`과 동일(h-12).

```
┌────────────────────────────────────────────┐
│ [로고]   [  클래스 셀렉트 (flex-1)  ▾ ]   [🏠] │   ← h-12
└────────────────────────────────────────────┘
```

- **로고(좌)**: 정사각형 박스(40×40), 내부 `object-contain` + 패딩. `logoImage`가 있을 때만 렌더, 없으면 미렌더.
- **셀렉트(중앙)**: 기존 `ClassDropdown` 그대로, `flex-1`로 가로 확장.
- **홈 버튼(우)**: `lucide-react`의 집 아이콘 버튼. `homepageUrl`이 있을 때만 렌더. 클릭 시 `window.open(url, '_blank', 'noopener,noreferrer')`.

기존 `Logo.tsx`(layout)는 현재 어디에도 렌더되지 않는 dead code이므로 이번 좌측 정사각 로고 용도로 **재사용/수정**한다. `LogoRenderer.tsx`(ui)는 이번 작업과 무관하므로 건드리지 않는다.

## 데이터 흐름

좌측 로고는 플랫폼 폴백 없이 **클래스 자체 `brandingImage`만** 사용한다(결정 #2). `useClassBranding` 훅이 이미 `GET /api/v1/classes/{id}`를 fetch 중이므로, 중복 fetch 없이 raw `logoImage`(= 클래스 `brandingImage`)와 `homepageUrl`을 추가로 노출하도록 최소 확장한다. 문서 타이틀에 쓰이는 resolved `text`/`mode`/`image`는 그대로 둔다.

```
AppShell
 └ useClassBranding(selectedClassId) → { mode, text, image, logoImage, homepageUrl, loaded }
     ├ Logo(logoImage)        // 좌측 정사각 로고
     ├ ClassDropdown(...)     // 중앙
     └ HomeButton(homepageUrl)// 우측 집 버튼
```

## 스키마 / API (Tier 2 — 비파괴)

- **Prisma**: `Class`에 `homepageUrl String? @map("home_url") @db.VarChar(500)` 추가. 비파괴 마이그레이션(`add_class_home_url`).
- **계약**: `ClassDto`(packages/shared)에 `homepageUrl: string | null` 추가.
- **GET `/api/v1/classes/{id}`**: 응답에 `homepageUrl` 포함.
- **PATCH `/api/v1/classes/{id}/settings`**: `homepageUrl` 수용. Zod로 `http(s)://` URL 검증, 빈 문자열은 `null`로 정규화. `class:settingsUpdated` 브로드캐스트 payload에 포함.

## 클래스 설정 UI (GeneralTab)

- **로고 섹션**: 모드 버튼 3종(기본/텍스트/이미지) + 텍스트 입력 **제거**. 이미지 업로더만 노출.
  - 이미지 업로드·저장 시: `brandingMode='image'`, `brandingImage=url`.
  - 이미지 제거 시: `brandingMode='inherit'`, `brandingImage=null`.
  - `brandingText`는 더 이상 UI에서 쓰지 않음(항상 `null` 전송). 컬럼은 보존.
- **홈페이지 URL 입력 필드** 신규 추가(설명 필드 아래). placeholder `https://...`, 저장 시 검증.

## 테스트

- `Logo`: 이미지 있을 때 `<img>` 렌더 / 없을 때 미렌더.
- `HomeButton`: URL 있을 때 렌더 + 클릭 시 `window.open` 호출 / 없을 때 미렌더.
- `homepageUrl` Zod 스키마: 유효 URL 통과 / 무효 URL 거부 / 빈값 → null.
- `GeneralTab`: 텍스트 모드 UI 부재 확인, URL 입력→저장 payload 검증.

## 비범위 (Out of scope)

- 플랫폼(admin) 레벨 브랜딩 설정 변경.
- `brandingText` 컬럼/`LogoRenderer.tsx` 삭제 (파괴적·무관).
- 로고 클릭 동작(순수 표시용).
