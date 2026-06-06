# 다크/라이트 모드 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `apps/web`에 라이트/다크/시스템 테마 전환을 추가하되, 현재 다크 화면은 1:1 박제해 무변화로 보존한다.

**Architecture:** shadcn식 의미 토큰(CSS 변수)을 `:root`(라이트)/`.dark`(다크)에 정의하고 `next-themes`로 `<html>`에 `.dark` 클래스를 토글한다. 하드코딩 색(`zinc-*`/hex)을 토큰 클래스로 영역별 치환한다. 다크 토큰 값 = 현재 색, 라이트 토큰 값 = 신규.

**Tech Stack:** Next.js 14 App Router, Tailwind CSS, `next-themes`, TypeScript strict.

**Spec:** `docs/superpowers/specs/2026-06-05-dark-light-theme-design.md`

> **검증 특성 주의:** 이 작업은 대부분 CSS/색상이라 단위 테스트로 검증되지 않는다. 핵심 검증은 두 가지다. ① **타입/린트/빌드 통과**(`pnpm --filter @campfire/web typecheck && lint`), ② **시각 검증**(chrome-devtools로 라이트/다크/시스템 실제 렌더 확인 + 다크 회귀=치환 전후 동일). 인프라(테마 지속·기본값)에만 단위 테스트를 둔다.

---

## File Structure

생성:
- `apps/web/src/components/providers/ThemeProvider.tsx` — next-themes 래퍼(클라이언트 컴포넌트)
- `scripts/theme/codemod-dominant-colors.mjs` — 지배색 1차 일괄 치환 스크립트(일회성, 결과는 수동 검토)

수정:
- `apps/web/package.json` — `next-themes` 의존성
- `apps/web/tailwind.config.ts` — `darkMode: 'class'` + 토큰 색상 등록
- `apps/web/src/app/globals.css` — `:root`/`.dark` 토큰 변수 정의 + 하드코딩 rgb 토큰화
- `apps/web/src/app/layout.tsx` — `<html suppressHydrationWarning>` + `ThemeProvider` 삽입
- `apps/web/src/components/ui/ProfileSettingsModal.tsx` — "테마" 섹션 추가
- (영역별) `apps/web/src/**/*.tsx` — 색상 className 토큰화

---

## PR-1: 인프라 + 토큰

### Task 1: next-themes 설치 + ThemeProvider

**Files:**
- Modify: `apps/web/package.json`
- Create: `apps/web/src/components/providers/ThemeProvider.tsx`
- Modify: `apps/web/src/app/layout.tsx:56-71`

- [ ] **Step 1: next-themes 설치**

Run (워크트리 루트에서):
```bash
pnpm --filter @campfire/web add next-themes
```
Expected: `package.json`에 `next-themes` 추가, lockfile 갱신.

- [ ] **Step 2: ThemeProvider 래퍼 작성**

Create `apps/web/src/components/providers/ThemeProvider.tsx`:
```tsx
'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
```

- [ ] **Step 3: layout에 ThemeProvider 삽입 + suppressHydrationWarning**

`apps/web/src/app/layout.tsx`에서 `<html ...>`에 `suppressHydrationWarning` 추가(next-themes가 클래스를 클라이언트에서 주입하므로 필수), `SessionProvider` 안쪽을 `ThemeProvider`로 감싼다.

`<html lang="ko" className={pretendard.variable}>` →
```tsx
<html lang="ko" className={pretendard.variable} suppressHydrationWarning>
```

import 추가:
```tsx
import { ThemeProvider } from '@/components/providers/ThemeProvider';
```

provider 중첩(기존 SessionProvider 내부, ToastProvider 바깥):
```tsx
<SessionProvider session={session}>
  <ThemeProvider>
    <ClientDiagnostics />
    <ToastProvider>{children}</ToastProvider>
  </ThemeProvider>
</SessionProvider>
```

- [ ] **Step 4: 빌드/타입 검증**

Run:
```bash
pnpm --filter @campfire/web typecheck
```
Expected: exit 0 (에러 없음).

- [ ] **Step 5: 런타임 깜빡임 회귀 확인**

dev 서버 기동 후 chrome-devtools로 첫 로드 시 흰 깜빡임 없이 다크로 시작하는지 확인(테스트계정 `cls-backend-5`). `localStorage`에 `theme` 키가 생기는지 확인.
Expected: 다크 그대로, 깜빡임 없음.

- [ ] **Step 6: Commit**

```bash
git add apps/web/package.json apps/web/src/components/providers/ThemeProvider.tsx apps/web/src/app/layout.tsx ../../pnpm-lock.yaml
git commit -m "feat(web): next-themes ThemeProvider 추가 (다크 기본·시스템 지원)"
```

---

### Task 2: 의미 토큰 정의 (다크=박제 / 라이트=신규)

**Files:**
- Modify: `apps/web/tailwind.config.ts:14-27`
- Modify: `apps/web/src/app/globals.css:8` (이후, `:root` 확장)

- [ ] **Step 1: globals.css에 토큰 변수 정의**

`apps/web/src/app/globals.css`의 기존 `:root { --titlebar-h: 0px; }` 블록을 다음으로 교체(라이트가 `:root` 기본, `.dark`가 다크 박제). 값은 hex를 공백구분 RGB가 아닌 hex 그대로 두고 Tailwind에서 `<alpha-value>` 없이 직접 참조한다:
```css
:root {
  --titlebar-h: 0px;

  /* === 라이트 테마 (신규) === */
  --background: #ffffff;
  --surface: #f7f8fa;
  --surface-raised: #ffffff;
  --border: #e3e5e8;
  --foreground: #1a1c1e;
  --muted-foreground: #5c6066;
  --hover: #eceef0;
  --scrollbar-thumb: #c5c8cc;
  --scrollbar-thumb-hover: #aab0b6;
}

.dark {
  /* === 다크 테마 (현재 화면 박제) === */
  --background: #202225;
  --surface: #313338;
  --surface-raised: #2b2d31;
  --border: #1e1f22;
  --foreground: #f4f4f5;        /* zinc-100 */
  --muted-foreground: #a1a1aa;  /* zinc-400 */
  --hover: #27272a;             /* zinc-800 */
  --scrollbar-thumb: #3f3f46;   /* zinc-700 */
  --scrollbar-thumb-hover: #52525b; /* zinc-600 */
}
```

- [ ] **Step 2: tailwind.config에 darkMode + 토큰 색상 등록**

`apps/web/tailwind.config.ts`의 `const config: Config = {` 바로 아래(=`content` 위 또는 옆)에 `darkMode: 'class',`를 추가하고, `theme.extend.colors`의 `campfire` 옆에 토큰을 추가:
```ts
const config: Config = {
  darkMode: 'class',
  content: [
    './src/**/*.{ts,tsx}',
    '../../packages/ui/src/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      // ...fontFamily 등 기존 유지...
      colors: {
        campfire: { /* 기존 그대로 */ },
        background: 'var(--background)',
        surface: 'var(--surface)',
        'surface-raised': 'var(--surface-raised)',
        border: 'var(--border)',
        foreground: 'var(--foreground)',
        'muted-foreground': 'var(--muted-foreground)',
        hover: 'var(--hover)',
      },
    },
  },
  // ...
};
```

- [ ] **Step 3: 스크롤바를 토큰화**

`globals.css`의 스크롤바 규칙을 변수 참조로 교체:
```css
::-webkit-scrollbar-thumb { background: var(--scrollbar-thumb); border-radius: 3px; }
::-webkit-scrollbar-thumb:hover { background: var(--scrollbar-thumb-hover); }
```

- [ ] **Step 4: 빌드 검증 (토큰이 클래스로 생성되는지)**

Run:
```bash
pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint
```
Expected: exit 0. (이 시점엔 컴포넌트가 토큰 클래스를 안 쓰므로 화면 무변화 — 다크 그대로.)

- [ ] **Step 5: Commit**

```bash
git add apps/web/tailwind.config.ts apps/web/src/app/globals.css
git commit -m "feat(web): 테마 의미 토큰 정의 (다크 박제·라이트 신규)"
```

---

### Task 3: 테마 토글 UI (ProfileSettingsModal)

**Files:**
- Modify: `apps/web/src/components/ui/ProfileSettingsModal.tsx` (설정 폼 영역 `:264` 부근)

- [ ] **Step 1: useTheme로 테마 섹션 추가**

`ProfileSettingsModal.tsx` 상단 import에 추가:
```tsx
import { useTheme } from 'next-themes';
```

컴포넌트 본문 상단(다른 hook들과 함께)에 추가:
```tsx
const { theme, setTheme } = useTheme();
```

설정 폼 컨테이너(`<div className="space-y-4 border-t border-[#202225] px-6 py-4">`, `:264`) 안 첫 항목으로 테마 라디오 그룹 삽입:
```tsx
<div>
  <label className="mb-1.5 block text-sm font-medium text-zinc-300">테마</label>
  <div className="grid grid-cols-3 gap-2">
    {([
      { value: 'light', label: '라이트' },
      { value: 'dark', label: '다크' },
      { value: 'system', label: '시스템' },
    ] as const).map((opt) => (
      <button
        key={opt.value}
        type="button"
        onClick={() => setTheme(opt.value)}
        className={`rounded-lg border px-3 py-2 text-sm transition-colors ${
          theme === opt.value
            ? 'border-campfire-500 bg-campfire-500/10 text-campfire-400'
            : 'border-zinc-700/80 bg-zinc-800/50 text-zinc-400 hover:text-zinc-200'
        }`}
      >
        {opt.label}
      </button>
    ))}
  </div>
</div>
```

> 주의: 이 토글 자체의 색은 PR-6에서 토큰화한다(지금은 기존 패턴과 일관되게 zinc 사용). next-themes의 `theme`은 마운트 전 `undefined`라 SSR 불일치가 없도록 `useTheme`는 클라이언트 컴포넌트(이 모달은 이미 `'use client'`)에서만 쓴다.

- [ ] **Step 2: 타입/린트 검증**

Run:
```bash
pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint
```
Expected: exit 0.

- [ ] **Step 3: 시각 검증 (3모드 전환)**

dev에서 설정 모달 열고 라이트/다크/시스템 클릭. `<html>` 클래스가 `.dark` 토글되고 `localStorage.theme`이 갱신되는지 확인. (이 시점엔 토큰 쓰는 컴포넌트가 없어 화면 색은 거의 안 변함 — 클래스 토글만 확인.)
Expected: 클릭 시 즉시 `<html class>` 변화, 새로고침 후 선택 유지.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/components/ui/ProfileSettingsModal.tsx
git commit -m "feat(web): 프로필 설정에 테마 전환 UI(라이트/다크/시스템) 추가"
```

---

## PR-2: 지배색 1차 코드모드

### Task 4: 지배색 일괄 치환 스크립트

**Files:**
- Create: `scripts/theme/codemod-dominant-colors.mjs`
- Modify: `apps/web/src/**/*.tsx` (스크립트 결과)

- [ ] **Step 1: 치환 대상 색의 정확한 출현 집계**

Run:
```bash
cd apps/web/src
grep -rhoE 'bg-zinc-(950|900|800)|text-zinc-(100|400|500)|border-zinc-(700|800)|#202225|#313338|#2b2d31|#1e1f22' . | sort | uniq -c | sort -rn
```
Expected: 매핑표 검증용 빈도 출력. (출력으로 매핑 누락/예외 후보 파악.)

- [ ] **Step 2: 코드모드 스크립트 작성**

Create `scripts/theme/codemod-dominant-colors.mjs`. **클래스 토큰 1:1 매핑만** 수행(문맥 모호한 색은 제외하고 수동으로 남김):
```js
// 다크=박제 원칙이므로, 토큰의 다크값이 기존 색과 동일한 매핑만 안전하다.
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const MAP = [
  // [정규식, 치환]  — Tailwind 유틸 접두사 보존
  [/\bbg-\[#202225\]/g, 'bg-background'],
  [/\bbg-zinc-950\b/g, 'bg-background'],   // #09090b 아님 주의: 검증에서 제외 후보 (Step1 확인)
  [/\bbg-\[#313338\]/g, 'bg-surface'],
  [/\bbg-\[#2b2d31\]/g, 'bg-surface-raised'],
  [/\bborder-\[#1e1f22\]/g, 'border-border'],
  [/\bborder-zinc-800\b/g, 'border-border'],
  [/\btext-zinc-100\b/g, 'text-foreground'],
  [/\btext-zinc-400\b/g, 'text-muted-foreground'],
  [/\bhover:bg-zinc-800\b/g, 'hover:bg-hover'],
];

const files = execSync('git ls-files "apps/web/src/**/*.tsx"', { encoding: 'utf8' })
  .split('\n').filter(Boolean);

let changed = 0;
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  let out = src;
  for (const [re, to] of MAP) out = out.replace(re, to);
  if (out !== src) { writeFileSync(f, out); changed++; }
}
console.log(`changed ${changed} files`);
```

> **주의:** Step 1 출력으로 `bg-zinc-950`/`bg-zinc-900` 중 실제 `#202225` 의미로 쓰인 것만 매핑에 남긴다. 색 값이 토큰 다크값과 정확히 일치하지 않으면 매핑에서 제거(다크 회귀 방지). 의심스러우면 제외하고 수동 영역 작업으로 미룬다.

- [ ] **Step 2.5: 매핑 확정 — Step 1 결과로 위험 매핑 제거**

Step 1 빈도 출력과 각 색의 실제 hex(예: `bg-zinc-950`=`#09090b`≠`#202225`)를 대조해, 토큰 다크값과 불일치하는 행을 `MAP`에서 삭제한다. 일치하는 것만 남긴다.

- [ ] **Step 3: 스크립트 실행 + diff 검토**

Run:
```bash
node scripts/theme/codemod-dominant-colors.mjs
git diff --stat
```
Expected: N개 파일 변경. `git diff`로 오치환(문맥상 다른 의미) 없는지 표본 검토.

- [ ] **Step 4: 다크 회귀 검증 (핵심)**

Run:
```bash
pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint
```
그리고 dev에서 **다크 모드**로 주요 화면(사이드바·채팅·모달)을 치환 전 스크린샷과 비교 — 픽셀 동일해야 함.
Expected: 타입/린트 통과, 다크 화면 무변화.

- [ ] **Step 5: Commit**

```bash
git add scripts/theme/codemod-dominant-colors.mjs apps/web/src
git commit -m "refactor(web): 지배색 토큰 클래스 1차 일괄 치환 (다크 무변화)"
```

---

## PR-3 ~ PR-6: 영역별 잔여 치환 + 라이트 값 검증

각 영역 PR은 아래 **공통 절차**를 따른다. 영역별로 별도 브랜치/커밋. 영역마다 라이트/다크/시스템을 실제 화면으로 검증한다.

### 공통 영역 마이그레이션 절차 (각 Task에 적용)

- [ ] **Step A: 영역 내 잔여 하드코딩 색 수집**

Run (영역 디렉토리 기준, 예시 경로는 각 Task 참조):
```bash
grep -rnoE 'zinc-[0-9]{2,3}|#[0-9a-fA-F]{6}|bg-white|text-white|rgb\(' <영역경로> | sort | uniq -c | sort -rn
```

- [ ] **Step B: 의미 매핑 결정**

수집된 각 색을 토큰으로 매핑. 토큰에 없는 의미(예: 멘션 파랑, 위험 빨강, 코드블록)는:
- 양쪽 테마 공통이면 그대로 둔다(예: `red-600`, `campfire-*`).
- 테마별로 달라야 하면 `globals.css`의 `:root`/`.dark`에 **새 토큰을 추가**하고 `tailwind.config`에 등록 후 사용.

- [ ] **Step C: 치환 적용 (수동, 문맥 확인)**

해당 영역 파일의 색 className을 토큰으로 교체. `bg-white`→`bg-surface-raised`, `text-white`→`text-foreground` 등 문맥에 맞게. 인라인 `style`/hex도 토큰 클래스 또는 `var(--token)`으로.

- [ ] **Step D: 라이트/다크/시스템 시각 검증**

dev에서 3모드 전환하며 해당 영역 렌더 확인:
- 다크: 치환 전과 동일(박제).
- 라이트: 대비·가독성 OK, 보이지 않는 흰 글자/검은 배경 없음.
- 시스템: OS 설정 따라 전환.

- [ ] **Step E: 검증 + Commit**

```bash
pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint
git add apps/web/src/<영역>
git commit -m "feat(web): <영역> 테마 토큰화 + 라이트 지원"
```

---

### Task 5 (PR-3): 사이드바

**영역경로:** `apps/web/src/features/chat/components/` 중 사이드바·채널목록·서버레일·카테고리 관련 파일 (예: `*Sidebar*`, `*ChannelList*`, `*Category*`). Step A의 grep으로 정확한 파일 확정.
공통 절차 A~E 적용.

### Task 6 (PR-4): 채팅 본문

**영역경로:** 메시지 리스트/아이템, 채팅 입력(`ChatInput`), 스레드, 멘션 렌더, `MarkdownContent`. **추가로** `globals.css`의 `.tiptap` 계열 하드코딩 rgb(`:106-261`)를 토큰화한다(멘션 파랑·코드블록·blockquote·placeholder 등 → `:root`/`.dark` 토큰 신설 후 `var()` 참조).
공통 절차 A~E 적용. 단 Step C에 `globals.css` TipTap 블록 포함.

### Task 7 (PR-5): 화상

**영역경로:** `apps/web/src/features/**` 중 `VideoRoom`·PiP·prejoin·LiveKit UI 관련. `globals.css`의 `.lk-*` 규칙 색 검토. **Review Gate 주의:** LiveKit token/webhook 로직은 미수정 — 색 className만 손댄다.
공통 절차 A~E 적용.

### Task 8 (PR-6): 모달·설정·전역 잔여

**영역경로:** 각종 모달(`ConfirmDialog`, `ProfileSettingsModal` 등 `components/ui/`), 토스트, 빈 상태, 그리고 `globals.css` 잔여 하드코딩(데스크톱 타이틀바 `#1e1f22`→토큰, `::selection`, date/time picker invert는 라이트에서 불필요하므로 `.dark`에서만 적용하도록 분기). Task 3에서 zinc로 남겨둔 테마 토글 UI 색도 여기서 토큰화.
공통 절차 A~E 적용.

- [ ] **최종 Step: 전역 회귀 스윕**

전 영역 토큰화 후 `grep -rnE 'zinc-[0-9]|#[0-9a-fA-F]{6}' apps/web/src`로 잔여 하드코딩을 재집계. 남은 것은 의도적(브랜드/공통색)인지 문서화하거나 토큰화. `pnpm --filter @campfire/web verify`(가능 시) 통과 확인.

---

## Self-Review 결과 (작성자 점검)

- **Spec 커버리지:** 토큰 체계(Task 2) / 전환 인프라(Task 1,3) / 영역 분할(Task 5~8) / 검증(각 Step D) / 특수케이스 globals.css(Task 6,8) — 모두 태스크 매핑됨. admin·DB동기화·톤재디자인은 spec §7 범위 밖으로 계획에서도 제외.
- **Placeholder:** 색상 작업 특성상 영역별 정확한 치환 코드는 실행 시 grep 결과에 의존 → "공통 절차 + 영역별 scope"로 구체화(가짜 TODO 아님). 인프라(Task1~4)는 실제 코드 전량 기재.
- **타입 일관성:** 토큰명(`background`/`surface`/`surface-raised`/`border`/`foreground`/`muted-foreground`/`hover`)을 globals.css·tailwind.config·사용처에서 동일 사용.
