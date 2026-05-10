# Desktop App (Electron) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 캠프파이어 학생/강사용 Electron 데스크톱 앱(`apps/desktop`)을 monorepo에 추가하고, hosted mode(운영 URL 로드)로 ~95% 코드를 재활용하면서 OS 알림·딥링크·badge·자동업데이트를 통합한다.

**Architecture:** `apps/desktop/electron/` 안의 main process가 BrowserWindow로 운영 URL을 로드. `contextBridge`로 안전한 IPC API를 renderer에 노출 (`window.campfireDesktop`). 운영 web의 `apps/web/src/hooks/use-desktop-bridge.ts`가 desktop 환경 감지 후 OS 기능 호출. Cloudflare R2 + electron-updater로 silent auto-update.

**Tech Stack:** Electron 33+, electron-builder, electron-updater, TypeScript, Cloudflare R2 (S3 API), GitHub Actions. 기존: Turborepo + pnpm, Next.js 15, NextAuth, Socket.io, LiveKit.

**Spec:** [docs/superpowers/specs/2026-05-10-desktop-app-design.md](../specs/2026-05-10-desktop-app-design.md)

**Domain prerequisite:** Phase H/J/E2E 시점에 운영 도메인 + Let's Encrypt cert 확보 필요. Phase A~G는 도메인 없어도 진행 가능 (localhost dev로 검증).

---

## Phase A: Scaffold

`apps/desktop/` 디렉토리 생성, package.json, tsconfig, 기본 main process Hello World.

### Task A1: Create `apps/desktop/` directory and package.json

**Files:**
- Create: `apps/desktop/package.json`
- Create: `apps/desktop/tsconfig.json`
- Create: `apps/desktop/.gitignore`
- Modify: `pnpm-workspace.yaml` (auto — workspace는 이미 `apps/*` glob)

- [ ] **Step 1: Create directory structure**

```bash
mkdir -p apps/desktop/electron apps/desktop/src apps/desktop/assets
```

- [ ] **Step 2: Write `apps/desktop/package.json`**

```json
{
  "name": "@campfire/desktop",
  "version": "0.0.0",
  "private": true,
  "main": "electron/main.js",
  "scripts": {
    "dev": "tsc -p tsconfig.json && APP_URL=${APP_URL:-http://localhost:3000} electron .",
    "build:tsc": "tsc -p tsconfig.json",
    "build:mac": "pnpm build:tsc && electron-builder --mac",
    "build:win": "pnpm build:tsc && electron-builder --win",
    "publish:mac": "pnpm build:tsc && electron-builder --mac --publish always",
    "publish:win": "pnpm build:tsc && electron-builder --win --publish always",
    "lint": "eslint electron/ src/",
    "typecheck": "tsc -p tsconfig.json --noEmit"
  },
  "devDependencies": {
    "@types/node": "^20.10.0",
    "electron": "^33.0.0",
    "electron-builder": "^25.0.0",
    "typescript": "^5.6.0"
  },
  "dependencies": {
    "electron-updater": "^6.3.0"
  }
}
```

- [ ] **Step 3: Write `apps/desktop/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "CommonJS",
    "moduleResolution": "node",
    "outDir": "./",
    "rootDir": "./",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "declaration": false,
    "sourceMap": true,
    "isolatedModules": true,
    "forceConsistentCasingInFileNames": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noImplicitReturns": true
  },
  "include": ["electron/**/*", "src/**/*"],
  "exclude": ["node_modules", "out", "dist"]
}
```

(Electron main process는 CommonJS — `import` 문법은 TypeScript가 컴파일해서 `require`로 변환)

- [ ] **Step 4: Write `apps/desktop/.gitignore`**

```
# Electron 빌드 출력
out/
dist/

# TypeScript 컴파일 산출물 (electron/ 안에 .js 생기는 것)
electron/**/*.js
electron/**/*.js.map
src/**/*.js
src/**/*.js.map

# 로컬
.DS_Store
```

- [ ] **Step 5: Install dependencies**

```bash
pnpm install
```

Expected: `apps/desktop/node_modules`에 electron + electron-builder + electron-updater 설치됨

- [ ] **Step 6: Verify package is recognized by workspace**

```bash
pnpm list -r --depth 0 | grep desktop
```
Expected: `@campfire/desktop@0.0.0 apps/desktop` 표시

- [ ] **Step 7: Commit**

```bash
git checkout -b feature/desktop-app
git add apps/desktop/package.json apps/desktop/tsconfig.json apps/desktop/.gitignore pnpm-lock.yaml
git commit -m "chore(desktop): scaffold apps/desktop package structure"
```

### Task A2: Hello World main process

**Files:**
- Create: `apps/desktop/electron/main.ts`

- [ ] **Step 1: Write minimal main process**

`apps/desktop/electron/main.ts`:
```typescript
import { app, BrowserWindow } from 'electron';
import path from 'node:path';

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: 'Campfire',
    backgroundColor: '#0a0a0a',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  // Phase A 임시: 환경변수 APP_URL이 있으면 로드, 없으면 about:blank
  const appUrl = process.env.APP_URL ?? 'about:blank';
  mainWindow.loadURL(appUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  // macOS는 cmd+Q로 명시 종료 전까지 살아있는 게 표준이지만,
  // Q6-2 합의대로 닫으면 종료 (다른 플랫폼과 동일)
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
```

- [ ] **Step 2: Compile + run**

```bash
pnpm --filter @campfire/desktop dev
```
Expected: Electron 창이 열림 (검은 배경, 1280×800), title "Campfire"

- [ ] **Step 3: Quit + verify clean exit**

cmd+Q (macOS) 또는 창 닫기. dev 명령이 정상 종료.

- [ ] **Step 4: Commit**

```bash
git add apps/desktop/electron/main.ts
git commit -m "feat(desktop): minimal main process with BrowserWindow"
```

### Task A3: Register in turbo.json

**Files:**
- Modify: `turbo.json`

- [ ] **Step 1: Read current turbo.json**

```bash
cat turbo.json
```
Expected: `tasks` block에 build/dev/test/test:coverage/lint/typecheck 정의됨

- [ ] **Step 2: turbo.json은 이미 모든 패키지 task 자동 발견**

`turbo.json`은 task 정의를 패키지 무관으로 가지므로 별도 수정 불필요. `pnpm --filter @campfire/desktop ...`로 직접 호출.

verify:
```bash
pnpm --filter @campfire/desktop typecheck
pnpm --filter @campfire/desktop lint
```
Expected: 둘 다 exit 0 (lint는 eslint config가 없으면 warning만 나오고 통과; 필요 시 다음 task에서 추가)

- [ ] **Step 3: ESLint config 추가 (lint task가 의미 있도록)**

`apps/desktop/.eslintrc.cjs`:
```javascript
module.exports = {
  extends: ['@campfire/eslint-config'],
  parserOptions: {
    project: './tsconfig.json',
    tsconfigRootDir: __dirname,
  },
  ignorePatterns: ['out/', 'dist/', '*.js', '*.js.map'],
};
```

verify:
```bash
pnpm --filter @campfire/desktop lint
```
Expected: exit 0, 경고 없음

- [ ] **Step 4: Commit**

```bash
git add apps/desktop/.eslintrc.cjs
git commit -m "chore(desktop): wire eslint config for desktop package"
```

---

## Phase B: BrowserWindow + Cookie 영속화

### Task B1: APP_URL 환경 변수 + dev 스크립트 정리

**Files:**
- Modify: `apps/desktop/electron/main.ts`
- Create: `apps/desktop/.env.example`

- [ ] **Step 1: Read current main.ts**

```bash
cat apps/desktop/electron/main.ts
```

- [ ] **Step 2: Add APP_URL fallback + url validation**

Replace the loadURL block in `apps/desktop/electron/main.ts`:

```typescript
function getAppUrl(): string {
  const url = process.env.APP_URL ?? 'http://localhost:3000';
  try {
    new URL(url); // throws if invalid
    return url;
  } catch {
    console.error(`[campfire] invalid APP_URL: "${url}"; falling back to about:blank`);
    return 'about:blank';
  }
}
```

Then in `createWindow()`:
```typescript
const appUrl = getAppUrl();
console.log(`[campfire] loading ${appUrl}`);
mainWindow.loadURL(appUrl);
```

- [ ] **Step 3: Create `.env.example`**

`apps/desktop/.env.example`:
```bash
# 데스크톱 앱이 로드할 URL.
# 로컬 개발: http://localhost:3000 (apps/web dev server)
# 운영: https://campfire.likelion.net (도메인 확보 후)
APP_URL=http://localhost:3000
```

- [ ] **Step 4: Verify**

apps/web dev server가 띄워져 있는 상태에서:
```bash
pnpm --filter @campfire/desktop dev
```
Expected: Electron 창이 캠프파이어 web의 /login 페이지 렌더 (또는 redirect 따라 적절한 페이지)

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/electron/main.ts apps/desktop/.env.example
git commit -m "feat(desktop): APP_URL env handling + dev fallback"
```

### Task B2: Cookie 영속화 검증

**Files:** None (manual verification)

Electron의 `session.defaultSession`은 BrowserWindow의 cookie를 자동으로 OS userData dir에 영속화함. 별도 코드 없이 동작.

- [ ] **Step 1: Run desktop app, open DevTools, log in to web**

```bash
APP_URL=http://localhost:3000 pnpm --filter @campfire/desktop dev
```
Electron 창에서 로그인 (seed 계정: student@likelion.org / password123)

- [ ] **Step 2: Inspect cookies via DevTools**

DevTools (cmd+option+i) → Application 탭 → Cookies → http://localhost:3000.
Expected: `__Secure-authjs.session-token` 또는 `authjs.session-token` cookie 존재

- [ ] **Step 3: Quit app, restart**

cmd+Q → 다시 `pnpm --filter @campfire/desktop dev`. 
Expected: 로그인 화면 거치지 않고 바로 채널 페이지 진입 (cookie 영속화 작동 확인)

- [ ] **Step 4: 다른 웹 브라우저에서 동일 URL 접속 시 데스크톱과 분리되어야 함**

Chrome에서 http://localhost:3000 → 로그인 안 된 상태 (Electron의 cookie jar는 분리됨). 정상.

- [ ] **Step 5: Document the verification**

`apps/desktop/README.md` 생성:
```markdown
# @campfire/desktop

캠프파이어 데스크톱 앱 (Electron, hosted mode).

## 개발

```bash
APP_URL=http://localhost:3000 pnpm --filter @campfire/desktop dev
```

## 빌드

```bash
pnpm --filter @campfire/desktop build:mac    # .dmg + .zip
pnpm --filter @campfire/desktop build:win    # .exe
```

## Cookie 영속화

Electron `session.defaultSession`이 자동 영속화. macOS는 `~/Library/Application Support/Campfire/Cookies`, Windows는 `%APPDATA%\Campfire\Cookies`에 저장.

세션 초기화: `app.getPath('userData')` 폴더 삭제.
```

- [ ] **Step 6: Commit**

```bash
git add apps/desktop/README.md
git commit -m "docs(desktop): readme with dev/build/cookie info"
```

---

## Phase C: IPC + contextBridge

### Task C1: IPC channel definitions

**Files:**
- Create: `apps/desktop/electron/ipc.ts`

- [ ] **Step 1: Write channel name + payload type definitions**

`apps/desktop/electron/ipc.ts`:
```typescript
// IPC 채널 이름과 payload 타입 정의 — main과 preload가 공유.
// renderer 측 타입은 src/bridge.ts와 apps/web의 use-desktop-bridge.ts에서 재선언.

export const IPC_CHANNELS = {
  APP_VERSION: 'app:version',
  NOTIFY_SHOW: 'notify:show',
  BADGE_SET: 'badge:set',
  SHELL_OPEN_EXTERNAL: 'shell:open-external',
  WINDOW_FOCUS: 'window:focus',     // main → renderer (push event)
  DEEP_LINK: 'deep-link',            // main → renderer (push event)
  NAVIGATE: 'navigate',              // main → renderer (push event, e.g., from notification click)
} as const;

export type NotifyPayload = {
  /** 알림 클릭 시 navigate할 URL (path 부분만, 예: "/channels/abc/def") */
  url?: string;
  /** 추가 컨텍스트 (분석/디버깅용) */
  context?: Record<string, string | number>;
};

export type NotifyArgs = {
  title: string;
  body: string;
  payload?: NotifyPayload;
};

export type BadgeSetArgs = number;

export type ShellOpenExternalArgs = string;
```

- [ ] **Step 2: Verify typecheck**

```bash
pnpm --filter @campfire/desktop typecheck
```
Expected: exit 0

- [ ] **Step 3: Commit**

```bash
git add apps/desktop/electron/ipc.ts
git commit -m "feat(desktop): ipc channel + payload type definitions"
```

### Task C2: Preload script with contextBridge

**Files:**
- Create: `apps/desktop/electron/preload.ts`
- Modify: `apps/desktop/electron/main.ts` (preload 등록)

- [ ] **Step 1: Write preload.ts**

`apps/desktop/electron/preload.ts`:
```typescript
import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type NotifyArgs, type NotifyPayload } from './ipc';

type DeepLinkHandler = (url: string) => void;
type FocusHandler = (focused: boolean) => void;
type NavigateHandler = (url: string) => void;

const deepLinkSubscribers = new Set<DeepLinkHandler>();
const focusSubscribers = new Set<FocusHandler>();
const navigateSubscribers = new Set<NavigateHandler>();

ipcRenderer.on(IPC_CHANNELS.DEEP_LINK, (_, url: string) => {
  for (const handler of deepLinkSubscribers) handler(url);
});
ipcRenderer.on(IPC_CHANNELS.WINDOW_FOCUS, (_, focused: boolean) => {
  for (const handler of focusSubscribers) handler(focused);
});
ipcRenderer.on(IPC_CHANNELS.NAVIGATE, (_, url: string) => {
  for (const handler of navigateSubscribers) handler(url);
});

contextBridge.exposeInMainWorld('campfireDesktop', {
  isDesktop: true,
  version: (): Promise<string> => ipcRenderer.invoke(IPC_CHANNELS.APP_VERSION),
  showNotification: (title: string, body: string, payload?: NotifyPayload): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.NOTIFY_SHOW, { title, body, payload } satisfies NotifyArgs),
  setBadgeCount: (count: number): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.BADGE_SET, count),
  openExternal: (url: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, url),
  onDeepLink: (handler: DeepLinkHandler): (() => void) => {
    deepLinkSubscribers.add(handler);
    return () => deepLinkSubscribers.delete(handler);
  },
  onWindowFocus: (handler: FocusHandler): (() => void) => {
    focusSubscribers.add(handler);
    return () => focusSubscribers.delete(handler);
  },
  onNavigate: (handler: NavigateHandler): (() => void) => {
    navigateSubscribers.add(handler);
    return () => navigateSubscribers.delete(handler);
  },
});
```

- [ ] **Step 2: Update main.ts to load preload**

In `apps/desktop/electron/main.ts`, find the `webPreferences` block and add `preload`:

```typescript
import path from 'node:path';

// ... in createWindow():
mainWindow = new BrowserWindow({
  // ... existing options ...
  webPreferences: {
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    preload: path.join(__dirname, 'preload.js'),  // .js because tsc compiles to .js
  },
});
```

- [ ] **Step 3: Add basic IPC handlers in main.ts**

Add to `apps/desktop/electron/main.ts`, after `app.whenReady()`:

```typescript
import { ipcMain, shell } from 'electron';
import { IPC_CHANNELS } from './ipc';

ipcMain.handle(IPC_CHANNELS.APP_VERSION, () => app.getVersion());
ipcMain.handle(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, (_, url: string) => shell.openExternal(url));
// notify/badge handlers는 Phase D, F에서 추가
```

- [ ] **Step 4: Compile + run + verify in DevTools**

```bash
APP_URL=http://localhost:3000 pnpm --filter @campfire/desktop dev
```

DevTools console에서:
```javascript
window.campfireDesktop.isDesktop          // true
await window.campfireDesktop.version()    // "0.0.0"
```
Expected: 두 호출 모두 정상 응답

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/electron/preload.ts apps/desktop/electron/main.ts
git commit -m "feat(desktop): preload + contextBridge with basic IPC handlers"
```

### Task C3: Web-side bridge hook (TDD)

**Files:**
- Create: `apps/web/src/hooks/use-desktop-bridge.ts`
- Create: `apps/web/src/hooks/use-desktop-bridge.test.ts`

- [ ] **Step 1: Write the failing test**

`apps/web/src/hooks/use-desktop-bridge.test.ts`:
```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDesktopBridge } from './use-desktop-bridge';

describe('useDesktopBridge', () => {
  afterEach(() => {
    delete (window as any).campfireDesktop;
  });

  it('returns isDesktop=false when running in plain web', () => {
    const { result } = renderHook(() => useDesktopBridge());
    expect(result.current.isDesktop).toBe(false);
  });

  it('returns isDesktop=true when window.campfireDesktop exists', () => {
    (window as any).campfireDesktop = { isDesktop: true };
    const { result } = renderHook(() => useDesktopBridge());
    expect(result.current.isDesktop).toBe(true);
  });

  it('showNotification is no-op in web', async () => {
    const { result } = renderHook(() => useDesktopBridge());
    await expect(result.current.showNotification('t', 'b')).resolves.toBeUndefined();
  });

  it('showNotification calls window.campfireDesktop in desktop', async () => {
    const showNotification = vi.fn().mockResolvedValue(undefined);
    (window as any).campfireDesktop = { isDesktop: true, showNotification };
    const { result } = renderHook(() => useDesktopBridge());
    await result.current.showNotification('hello', 'world', { url: '/x' });
    expect(showNotification).toHaveBeenCalledWith('hello', 'world', { url: '/x' });
  });

  it('setBadgeCount no-op in web', async () => {
    const { result } = renderHook(() => useDesktopBridge());
    await expect(result.current.setBadgeCount(5)).resolves.toBeUndefined();
  });

  it('onDeepLink returns unsubscribe function', () => {
    const unsubscribe = vi.fn();
    (window as any).campfireDesktop = { isDesktop: true, onDeepLink: () => unsubscribe };
    const { result } = renderHook(() => useDesktopBridge());
    const cleanup = result.current.onDeepLink(() => {});
    cleanup();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('onDeepLink in web returns no-op cleanup', () => {
    const { result } = renderHook(() => useDesktopBridge());
    const cleanup = result.current.onDeepLink(() => {});
    expect(() => cleanup()).not.toThrow();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
pnpm --filter @campfire/web test src/hooks/use-desktop-bridge.test.ts 2>&1 | tail -10
```
Expected: FAIL with "Cannot find module './use-desktop-bridge'"

- [ ] **Step 3: Write the hook**

`apps/web/src/hooks/use-desktop-bridge.ts`:
```typescript
'use client';

import { useMemo } from 'react';

export type NotifyPayload = {
  url?: string;
  context?: Record<string, string | number>;
};

type CampfireDesktopAPI = {
  isDesktop: true;
  version: () => Promise<string>;
  showNotification: (title: string, body: string, payload?: NotifyPayload) => Promise<void>;
  setBadgeCount: (count: number) => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  onDeepLink: (handler: (url: string) => void) => () => void;
  onWindowFocus: (handler: (focused: boolean) => void) => () => void;
  onNavigate: (handler: (url: string) => void) => () => void;
};

declare global {
  interface Window {
    campfireDesktop?: CampfireDesktopAPI;
  }
}

const NOOP = () => {};
const NOOP_UNSUBSCRIBE = () => {};
const NOOP_PROMISE = () => Promise.resolve();
const NOOP_VERSION = () => Promise.resolve('web');

export function useDesktopBridge() {
  return useMemo(() => {
    const api =
      typeof window !== 'undefined' ? window.campfireDesktop : undefined;
    const isDesktop = !!api;
    return {
      isDesktop,
      version: api?.version ?? NOOP_VERSION,
      showNotification: api?.showNotification ?? NOOP_PROMISE,
      setBadgeCount: api?.setBadgeCount ?? (() => Promise.resolve()),
      openExternal: api?.openExternal ?? NOOP_PROMISE,
      onDeepLink: api ? api.onDeepLink : (_h: (url: string) => void) => NOOP_UNSUBSCRIBE,
      onWindowFocus: api ? api.onWindowFocus : (_h: (focused: boolean) => void) => NOOP_UNSUBSCRIBE,
      onNavigate: api ? api.onNavigate : (_h: (url: string) => void) => NOOP_UNSUBSCRIBE,
      _noop: NOOP,
    };
  }, []);
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
pnpm --filter @campfire/web test src/hooks/use-desktop-bridge.test.ts 2>&1 | tail -10
```
Expected: 7 tests pass

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/hooks/use-desktop-bridge.ts apps/web/src/hooks/use-desktop-bridge.test.ts
git commit -m "feat(web): use-desktop-bridge hook + unit tests"
```

---

## Phase D: OS 알림

### Task D1: notification.ts main process

**Files:**
- Create: `apps/desktop/electron/notification.ts`
- Modify: `apps/desktop/electron/main.ts`

- [ ] **Step 1: Write notification module**

`apps/desktop/electron/notification.ts`:
```typescript
import { Notification, type BrowserWindow, ipcMain } from 'electron';
import { IPC_CHANNELS, type NotifyArgs } from './ipc';

let getMainWindow: () => BrowserWindow | null = () => null;

export function registerNotificationHandlers(getWindow: () => BrowserWindow | null) {
  getMainWindow = getWindow;

  ipcMain.handle(IPC_CHANNELS.NOTIFY_SHOW, async (_, args: NotifyArgs) => {
    const win = getMainWindow();
    // 앱이 포커스 상태면 web 자체 toast가 보이므로 OS 알림 suppress
    if (win?.isFocused()) return;

    if (!Notification.isSupported()) return;

    const notification = new Notification({
      title: args.title,
      body: args.body,
      silent: false,
    });

    notification.on('click', () => {
      const targetWin = getMainWindow();
      if (!targetWin) return;
      // 창 살리기 + 포커스
      if (targetWin.isMinimized()) targetWin.restore();
      targetWin.show();
      targetWin.focus();
      // navigate 이벤트 발송 (renderer가 받아서 router.push)
      if (args.payload?.url) {
        targetWin.webContents.send(IPC_CHANNELS.NAVIGATE, args.payload.url);
      }
    });

    notification.show();
  });
}
```

- [ ] **Step 2: Wire up in main.ts**

Add to `apps/desktop/electron/main.ts`:

```typescript
import { registerNotificationHandlers } from './notification';

// ... after createWindow + app.whenReady ...
registerNotificationHandlers(() => mainWindow);
```

(이건 createWindow 직후, ipcMain.handle 다른 등록과 같은 위치에 두면 됨. 핵심은 mainWindow 참조 함수를 전달.)

- [ ] **Step 3: Add focus tracking to forward window:focus events**

In `createWindow()` of `main.ts`, after creating `mainWindow`:
```typescript
mainWindow.on('focus', () => {
  mainWindow?.webContents.send(IPC_CHANNELS.WINDOW_FOCUS, true);
});
mainWindow.on('blur', () => {
  mainWindow?.webContents.send(IPC_CHANNELS.WINDOW_FOCUS, false);
});
```

- [ ] **Step 4: Verify in dev**

```bash
APP_URL=http://localhost:3000 pnpm --filter @campfire/desktop dev
```

DevTools console:
```javascript
await window.campfireDesktop.showNotification('테스트', '안녕하세요', { url: '/login' });
```

다른 앱으로 포커스 옮긴 후 다시 호출:
- 포커스 X → OS 알림 표시. 클릭하면 창 복귀 + `/login` 이동
- 포커스 O → 알림 표시 안 됨 (suppressed)

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/electron/notification.ts apps/desktop/electron/main.ts
git commit -m "feat(desktop): OS notification IPC handler with focus suppression"
```

### Task D2: Web-side notification hook

**Files:**
- Create: `apps/web/src/hooks/use-desktop-notifications.ts`
- Create: `apps/web/src/hooks/use-desktop-notifications.test.ts`
- Modify: `apps/web/src/components/(chat)/socket-listener.tsx` (또는 socket 이벤트 처리하는 기존 파일 — 단계 1에서 정확한 위치 식별)

- [ ] **Step 1: Identify Socket.io message:new handler**

```bash
grep -rn "message:new\|messageNew\|new_message" apps/web/src/ 2>/dev/null | head -5
```

Expected: 1~3개 매치. Socket.io listener가 message 수신하는 위치 확인.

If 없거나 모호하면, 가장 인접한 chat layout 또는 channel page의 useEffect를 찾는다 (채널 진입 시 socket 이벤트 구독하는 곳).

- [ ] **Step 2: Write the failing test**

`apps/web/src/hooks/use-desktop-notifications.test.ts`:
```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDesktopNotifications } from './use-desktop-notifications';

const mockShowNotification = vi.fn();

beforeEach(() => {
  mockShowNotification.mockClear();
  (window as any).campfireDesktop = {
    isDesktop: true,
    showNotification: mockShowNotification,
  };
});

afterEach(() => {
  delete (window as any).campfireDesktop;
});

describe('useDesktopNotifications', () => {
  it('does nothing when not desktop', () => {
    delete (window as any).campfireDesktop;
    const { result } = renderHook(() => useDesktopNotifications());
    act(() => result.current.notifyMessage({
      senderName: 'A',
      preview: 'hi',
      classId: 'c',
      channelId: 'ch',
      messageId: 'm',
    }));
    expect(mockShowNotification).not.toHaveBeenCalled();
  });

  it('formats message notification with url payload', () => {
    const { result } = renderHook(() => useDesktopNotifications());
    act(() => result.current.notifyMessage({
      senderName: '재헌',
      preview: '회의 직전 슬라이드 봐줘',
      classId: 'class-a',
      channelId: 'ch-1',
      messageId: 'msg-99',
    }));
    expect(mockShowNotification).toHaveBeenCalledWith(
      '재헌',
      '회의 직전 슬라이드 봐줘',
      { url: '/channels/class-a/ch-1?msg=msg-99' }
    );
  });

  it('formats DM notification', () => {
    const { result } = renderHook(() => useDesktopNotifications());
    act(() => result.current.notifyDirectMessage({
      senderName: '강사',
      preview: '안녕하세요',
      channelId: 'dm-42',
      messageId: 'msg-7',
    }));
    expect(mockShowNotification).toHaveBeenCalledWith(
      '강사',
      '안녕하세요',
      { url: '/dm/dm-42?msg=msg-7' }
    );
  });

  it('truncates long preview to 200 chars', () => {
    const long = '가'.repeat(300);
    const { result } = renderHook(() => useDesktopNotifications());
    act(() => result.current.notifyMessage({
      senderName: 'A',
      preview: long,
      classId: 'c',
      channelId: 'ch',
      messageId: 'm',
    }));
    const arg = mockShowNotification.mock.calls[0]![1];
    expect(arg.length).toBeLessThanOrEqual(200);
    expect(arg.endsWith('…')).toBe(true);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

```bash
pnpm --filter @campfire/web test src/hooks/use-desktop-notifications.test.ts 2>&1 | tail -10
```
Expected: FAIL with "Cannot find module"

- [ ] **Step 4: Write the hook**

`apps/web/src/hooks/use-desktop-notifications.ts`:
```typescript
'use client';

import { useCallback } from 'react';
import { useDesktopBridge } from './use-desktop-bridge';

const MAX_PREVIEW = 200;

function truncate(text: string): string {
  if (text.length <= MAX_PREVIEW) return text;
  return text.slice(0, MAX_PREVIEW - 1) + '…';
}

export type ChannelMessageEvent = {
  senderName: string;
  preview: string;
  classId: string;
  channelId: string;
  messageId: string;
};

export type DirectMessageEvent = {
  senderName: string;
  preview: string;
  channelId: string;
  messageId: string;
};

export function useDesktopNotifications() {
  const { isDesktop, showNotification } = useDesktopBridge();

  const notifyMessage = useCallback((event: ChannelMessageEvent) => {
    if (!isDesktop) return;
    void showNotification(event.senderName, truncate(event.preview), {
      url: `/channels/${event.classId}/${event.channelId}?msg=${event.messageId}`,
    });
  }, [isDesktop, showNotification]);

  const notifyDirectMessage = useCallback((event: DirectMessageEvent) => {
    if (!isDesktop) return;
    void showNotification(event.senderName, truncate(event.preview), {
      url: `/dm/${event.channelId}?msg=${event.messageId}`,
    });
  }, [isDesktop, showNotification]);

  return { notifyMessage, notifyDirectMessage };
}
```

- [ ] **Step 5: Run test to verify it passes**

```bash
pnpm --filter @campfire/web test src/hooks/use-desktop-notifications.test.ts 2>&1 | tail -10
```
Expected: 4 tests pass

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/hooks/use-desktop-notifications.ts apps/web/src/hooks/use-desktop-notifications.test.ts
git commit -m "feat(web): desktop notifications hook with message/dm formatters"
```

### Task D3: Wire notification hook into Socket.io listener

**Files:**
- Modify: Socket.io listener identified in Task D2 Step 1

이 task는 web 코드베이스의 실제 Socket.io listener 구조에 의존. 구현자는 단계 1의 grep 결과를 보고 적절한 위치를 결정.

- [ ] **Step 1: Re-read identified file**

```bash
# 예: socket-listener.tsx 또는 use-channel-messages.ts
cat <identified_file>
```

확인할 것:
- `socket.on('message:new', ...)` 또는 동등한 이벤트 핸들러 위치
- 핸들러가 받는 message 객체의 shape (senderName / content / channelId 등 필드명)
- 이 핸들러가 React 컴포넌트인지 hook인지

- [ ] **Step 2: Add `useDesktopNotifications` import + invocation**

핸들러 안에서:
```typescript
import { useDesktopNotifications } from '@/hooks/use-desktop-notifications';

// ... in component or hook:
const { notifyMessage } = useDesktopNotifications();

socket.on('message:new', (msg: ChannelMessage) => {
  // ... 기존 처리 ...

  // 데스크톱 알림 발송 (현재 채널이 아닐 때만? — 사용자 행동 기반 결정 필요)
  // MVP: 무조건 알림 (단, OS 알림 자체는 main process가 window 포커스 시 suppress)
  notifyMessage({
    senderName: msg.sender.name,
    preview: msg.content,
    classId: msg.classId,
    channelId: msg.channelId,
    messageId: msg.id,
  });
});
```

`msg.sender.name` 등 정확한 필드명은 단계 1에서 확인한 type에 맞게 조정.

- [ ] **Step 3: Same for DM**

DM 이벤트 핸들러를 찾고 (예: `dm:new` 또는 `direct-message:new`):
```bash
grep -rn "dm:new\|direct.*message\|directMessage" apps/web/src/ 2>/dev/null | head
```
같은 패턴으로 `notifyDirectMessage`를 호출.

- [ ] **Step 4: Verify**

데스크톱 앱에서 student@likelion.org 로그인. 다른 브라우저에서 instructor@likelion.org 로그인 후 메시지 전송. 데스크톱 앱이 백그라운드면 OS 알림 표시. 클릭 시 해당 채널로 이동.

- [ ] **Step 5: Commit**

```bash
git add <identified_file>
git commit -m "feat(web): wire desktop notifications into socket message handlers"
```

---

## Phase E: 딥링크 + Single-instance lock

### Task E1: Single-instance lock + protocol registration

**Files:**
- Modify: `apps/desktop/electron/main.ts`

- [ ] **Step 1: Add single-instance lock at top of main.ts**

`apps/desktop/electron/main.ts`의 import 후 + `app.whenReady()` 전에:

```typescript
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', (_event, argv) => {
  // 두 번째 인스턴스가 시작하면 첫 인스턴스로 포커스 이동
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
  // 두 번째 인스턴스가 받은 deep-link 인자를 첫 인스턴스에 전달
  // (Windows에서 deep link는 process.argv 마지막 인자로 들어옴)
  const deepLinkArg = argv.find((arg) => arg.startsWith('campfire://'));
  if (deepLinkArg) {
    mainWindow?.webContents.send(IPC_CHANNELS.DEEP_LINK, deepLinkArg);
  }
});
```

- [ ] **Step 2: Register protocol scheme**

Add after lock check, before `app.whenReady()`:

```typescript
if (process.defaultApp) {
  // dev 환경: process.argv[1]이 main.js
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient('campfire', process.execPath, [path.resolve(process.argv[1]!)]);
  }
} else {
  app.setAsDefaultProtocolClient('campfire');
}
```

- [ ] **Step 3: Handle macOS open-url event**

Add after `app.on('window-all-closed', ...)`:

```typescript
app.on('open-url', (event, url) => {
  event.preventDefault();
  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send(IPC_CHANNELS.DEEP_LINK, url);
  } else {
    // 앱이 아직 안 떠있으면 첫 창이 만들어진 후 전달
    app.whenReady().then(() => {
      setTimeout(() => {
        mainWindow?.webContents.send(IPC_CHANNELS.DEEP_LINK, url);
      }, 500); // 페이지 로드 안정화
    });
  }
});
```

- [ ] **Step 4: Handle initial Windows deep link from argv**

Modify `createWindow()`:
```typescript
function createWindow() {
  // ... existing window creation ...

  // Windows: 첫 실행 시 deep link 인자 처리
  const initialDeepLink = process.argv.find((arg) => arg.startsWith('campfire://'));
  if (initialDeepLink) {
    mainWindow.webContents.once('did-finish-load', () => {
      mainWindow?.webContents.send(IPC_CHANNELS.DEEP_LINK, initialDeepLink);
    });
  }
}
```

- [ ] **Step 5: Verify single-instance lock**

dev에서 두 번째 instance 띄우기 어려우니 빌드 후 검증 (Phase G에서). 임시 검증:

```bash
pnpm --filter @campfire/desktop dev
# 다른 터미널에서:
pnpm --filter @campfire/desktop dev
```
Expected: 두 번째 명령은 즉시 종료 (또는 첫 창에 포커스). 두 창이 동시에 열리지 않음

- [ ] **Step 6: Commit**

```bash
git add apps/desktop/electron/main.ts
git commit -m "feat(desktop): single-instance lock + campfire:// protocol registration"
```

### Task E2: Web-side deep link handler

**Files:**
- Modify: `apps/web/src/app/layout.tsx` (또는 root client component)
- Create: `apps/web/src/components/desktop-deep-link-listener.tsx`

- [ ] **Step 1: Write the listener component**

`apps/web/src/components/desktop-deep-link-listener.tsx`:
```typescript
'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useDesktopBridge } from '@/hooks/use-desktop-bridge';

/**
 * campfire://channel/<classId>/<channelId>  → /channels/<classId>/<channelId>
 * campfire://dm/<channelId>                → /dm/<channelId>
 * campfire://message/<classId>/<channelId>/<messageId>  → /channels/.../...?msg=<id>
 */
function parseDeepLink(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'campfire:') return null;

    // URL("campfire://channel/abc/def")의 경우:
    //   parsed.host = "channel", parsed.pathname = "/abc/def"
    const segments = [parsed.host, ...parsed.pathname.split('/').filter(Boolean)];

    if (segments[0] === 'channel' && segments.length >= 3) {
      return `/channels/${segments[1]}/${segments[2]}`;
    }
    if (segments[0] === 'dm' && segments.length >= 2) {
      return `/dm/${segments[1]}`;
    }
    if (segments[0] === 'message' && segments.length >= 4) {
      return `/channels/${segments[1]}/${segments[2]}?msg=${segments[3]}`;
    }
    return null;
  } catch {
    return null;
  }
}

export function DesktopDeepLinkListener() {
  const router = useRouter();
  const { isDesktop, onDeepLink, onNavigate } = useDesktopBridge();

  useEffect(() => {
    if (!isDesktop) return;

    const offDeepLink = onDeepLink((url) => {
      const path = parseDeepLink(url);
      if (path) router.push(path);
    });

    // 알림 클릭에서 오는 navigate (URL은 이미 path 형태)
    const offNavigate = onNavigate((url) => {
      router.push(url);
    });

    return () => {
      offDeepLink();
      offNavigate();
    };
  }, [isDesktop, onDeepLink, onNavigate, router]);

  return null;
}
```

- [ ] **Step 2: Add a unit test for parseDeepLink**

`apps/web/src/components/desktop-deep-link-listener.test.ts`:

(parseDeepLink를 export 추가 — `desktop-deep-link-listener.tsx` 안에서 `export function parseDeepLink` 로 변경)

```typescript
import { describe, it, expect } from 'vitest';
import { parseDeepLink } from './desktop-deep-link-listener';

describe('parseDeepLink', () => {
  it('parses channel URL', () => {
    expect(parseDeepLink('campfire://channel/abc/def')).toBe('/channels/abc/def');
  });
  it('parses DM URL', () => {
    expect(parseDeepLink('campfire://dm/dm-42')).toBe('/dm/dm-42');
  });
  it('parses message URL with msg query', () => {
    expect(parseDeepLink('campfire://message/c1/ch1/m99')).toBe('/channels/c1/ch1?msg=m99');
  });
  it('returns null for unknown action', () => {
    expect(parseDeepLink('campfire://unknown/abc')).toBe(null);
  });
  it('returns null for non-campfire scheme', () => {
    expect(parseDeepLink('https://example.com/x')).toBe(null);
  });
  it('returns null for malformed URL', () => {
    expect(parseDeepLink('not a url at all')).toBe(null);
  });
});
```

- [ ] **Step 3: Run test**

```bash
pnpm --filter @campfire/web test src/components/desktop-deep-link-listener.test.ts 2>&1 | tail -10
```
Expected: 6 tests pass

- [ ] **Step 4: Mount the listener in root layout**

`apps/web/src/app/layout.tsx`의 body 안에 추가:

```typescript
import { DesktopDeepLinkListener } from '@/components/desktop-deep-link-listener';

// in render:
<body>
  <SessionProvider session={session}>
    <DesktopDeepLinkListener />
    {children}
  </SessionProvider>
</body>
```

(layout.tsx의 정확한 구조에 맞게 — DesktopDeepLinkListener는 SessionProvider 내부 또는 외부 어디든 무관, 하지만 router.push가 필요하므로 client-rendered tree 내부)

- [ ] **Step 5: Manual verification**

```bash
APP_URL=http://localhost:3000 pnpm --filter @campfire/desktop dev
```
DevTools console에서:
```javascript
// 시뮬레이션: deep link IPC 이벤트 발사
// (실제 프로토콜 핸들러는 빌드 후 OS 등록 필요하므로 manual test는 console로)
window.dispatchEvent(new CustomEvent('test-deep-link'));
```

별 시뮬레이션 어려우니 macOS terminal에서 직접 (빌드 안 한 dev 환경에서는 protocol handler 등록 안 됨):
```bash
open campfire://channel/abc/def
```
이건 빌드 후에만 제대로 동작. dev에서는 단위 테스트로 검증한 것 + Phase G 빌드 후 E2E.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/desktop-deep-link-listener.tsx apps/web/src/components/desktop-deep-link-listener.test.ts apps/web/src/app/layout.tsx
git commit -m "feat(web): desktop deep-link listener with router push"
```

---

## Phase F: Badge / Unread Count

### Task F1: Badge IPC handler

**Files:**
- Create: `apps/desktop/electron/badge.ts`
- Modify: `apps/desktop/electron/main.ts`

- [ ] **Step 1: Write badge module**

`apps/desktop/electron/badge.ts`:
```typescript
import { app, BrowserWindow, ipcMain, nativeImage } from 'electron';
import { IPC_CHANNELS } from './ipc';

let getMainWindow: () => BrowserWindow | null = () => null;

export function registerBadgeHandlers(getWindow: () => BrowserWindow | null) {
  getMainWindow = getWindow;

  ipcMain.handle(IPC_CHANNELS.BADGE_SET, (_, count: number) => {
    const safeCount = Math.max(0, Math.floor(count));

    // macOS: app-level badge
    if (process.platform === 'darwin') {
      app.setBadgeCount(safeCount);
      return;
    }

    // Windows: BrowserWindow overlay icon
    if (process.platform === 'win32') {
      const win = getMainWindow();
      if (!win) return;
      if (safeCount === 0) {
        win.setOverlayIcon(null, '');
      } else {
        // Phase F MVP: 단순한 빨간 점 PNG (assets에 미리 준비)
        // 실제 숫자 배지는 dynamic image generation 필요 — Phase 2 검토
        const overlay = nativeImage.createFromPath(
          require('node:path').join(__dirname, '../assets/badge-dot.png')
        );
        win.setOverlayIcon(overlay, `${safeCount} unread`);
      }
    }
    // Linux는 platform-dependent: 일부 DE만 지원, MVP에서 미지원
  });
}
```

- [ ] **Step 2: Add badge dot asset**

`apps/desktop/assets/badge-dot.png` — 16×16 빨간 점 PNG. 디자이너 자산 미정 시 임시:

```bash
# ImageMagick으로 임시 생성 (나중에 디자이너 교체)
which convert && convert -size 16x16 xc:transparent -fill red -draw "circle 8,8 8,2" apps/desktop/assets/badge-dot.png
# 또는 단순 도트 fallback (수동 생성도 무방)
```

ImageMagick 없으면 임시 placeholder는 git에 안 올리고 Phase F 시작 시 디자이너 자산 받기. 그때까지는 macOS만 동작.

- [ ] **Step 3: Wire up in main.ts**

```typescript
import { registerBadgeHandlers } from './badge';

// after registerNotificationHandlers:
registerBadgeHandlers(() => mainWindow);
```

- [ ] **Step 4: Verify (macOS)**

```bash
APP_URL=http://localhost:3000 pnpm --filter @campfire/desktop dev
```
DevTools console:
```javascript
await window.campfireDesktop.setBadgeCount(5);  // dock에 5 배지
await window.campfireDesktop.setBadgeCount(0);  // 배지 제거
```

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/electron/badge.ts apps/desktop/electron/main.ts apps/desktop/assets/badge-dot.png
git commit -m "feat(desktop): badge count IPC handler (mac dock + win overlay)"
```

### Task F2: Web-side unread subscription

**Files:**
- Create: `apps/web/src/hooks/use-desktop-badge.ts`
- Modify: 적절한 root client (예: `apps/web/src/app/layout.tsx` 또는 chat layout)

- [ ] **Step 1: Identify unread count source**

```bash
grep -rn "unread\|unread_count\|unreadCount" apps/web/src/ 2>/dev/null | head -10
```

기존에 unread 추적하는 store/hook 위치 확인. 없으면 MVP는 store-driven 대신 socket 이벤트 카운팅으로 간단히.

- [ ] **Step 2: Write the hook**

`apps/web/src/hooks/use-desktop-badge.ts`:
```typescript
'use client';

import { useEffect } from 'react';
import { useDesktopBridge } from './use-desktop-bridge';

/**
 * unread count를 OS badge에 동기화. 호출자가 unread 값을 props/store로 전달.
 * 이 훅은 단순 sync; unread 자체의 source of truth는 별도.
 */
export function useDesktopBadge(unreadCount: number) {
  const { isDesktop, setBadgeCount } = useDesktopBridge();

  useEffect(() => {
    if (!isDesktop) return;
    void setBadgeCount(unreadCount);
  }, [isDesktop, unreadCount, setBadgeCount]);
}
```

- [ ] **Step 3: Wire into layout**

unread를 추적하는 컴포넌트 (예: chat layout)에서:
```typescript
import { useDesktopBadge } from '@/hooks/use-desktop-badge';

// in component:
const totalUnread = useTotalUnreadStore((s) => s.count); // 가상 — 실제 store 사용
useDesktopBadge(totalUnread);
```

unread store가 아직 없다면 MVP에선 더 간단히: Socket message 카운터 + 채널 진입 시 0.

- [ ] **Step 4: Verify**

데스크톱 앱에서 다른 브라우저로 메시지 전송 → 데스크톱 dock badge 증가. 채널 진입하면 0으로.

(MVP는 정확도보다 동작이 우선. Phase 2에 unread 정밀화)

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/hooks/use-desktop-badge.ts <identified-layout>
git commit -m "feat(web): desktop badge sync with unread count"
```

---

## Phase G: 빌드 (electron-builder)

### Task G1: electron-builder.yml

**Files:**
- Create: `apps/desktop/electron-builder.yml`
- Create: `apps/desktop/assets/entitlements.mac.plist`
- Create: `apps/desktop/assets/icon.icns` (디자이너 자산, 임시 placeholder OK)
- Create: `apps/desktop/assets/icon.ico`

- [ ] **Step 1: Write electron-builder.yml**

`apps/desktop/electron-builder.yml`:
```yaml
# 도메인 후보: campfire.likelion.net (확정 시 그대로 reverse-DNS)
# 변경 시 spec/plan 일괄 갱신
appId: net.likelion.campfire
productName: Campfire
directories:
  output: out
files:
  - "electron/**/*.js"
  - "electron/**/*.js.map"
  - "src/**/*.js"
  - "package.json"
  - "!**/*.ts"
  - "!**/*.test.*"
asar: true

mac:
  target:
    - target: dmg
      arch: [universal]
    - target: zip
      arch: [universal]
  category: public.app-category.education
  icon: assets/icon.icns
  hardenedRuntime: false  # Phase 1 unsigned
  entitlements: assets/entitlements.mac.plist
  entitlementsInherit: assets/entitlements.mac.plist
  extendInfo:
    NSCameraUsageDescription: "캠프파이어 화상 강의에서 카메라를 사용합니다"
    NSMicrophoneUsageDescription: "캠프파이어 화상 강의에서 마이크를 사용합니다"
    CFBundleURLTypes:
      - CFBundleURLName: net.likelion.campfire
        CFBundleURLSchemes:
          - campfire

win:
  target:
    - target: nsis
      arch: [x64]
  icon: assets/icon.ico
  publisherName: Likelion
nsis:
  oneClick: false
  perMachine: false
  allowToChangeInstallationDirectory: true
  createDesktopShortcut: true
  createStartMenuShortcut: true

publish:
  provider: generic
  url: https://desktop.<domain>/  # 도메인 확보 후 갱신
```

- [ ] **Step 2: Write entitlements.mac.plist**

`apps/desktop/assets/entitlements.mac.plist`:
```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.device.camera</key>
  <true/>
  <key>com.apple.security.device.microphone</key>
  <true/>
  <key>com.apple.security.network.client</key>
  <true/>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key>
  <true/>
  <key>com.apple.security.cs.allow-jit</key>
  <true/>
</dict>
</plist>
```

- [ ] **Step 3: Generate placeholder icons**

디자이너 자산 미정인 동안 임시:

```bash
# macOS .icns 생성 (1024x1024 PNG → .iconset → .icns)
# (실제로는 디자이너 자산 받아서 교체)
mkdir -p apps/desktop/assets
# 임시: 단순 단색 PNG로 .icns 만들기 (디자이너 자산 들어오면 교체)
which iconutil && {
  mkdir /tmp/campfire.iconset
  for size in 16 32 64 128 256 512; do
    convert -size ${size}x${size} xc:'#0a0a0a' -fill '#f59e0b' -draw "circle $((size/2)),$((size/2)) $((size/2)),$((size/4))" /tmp/campfire.iconset/icon_${size}x${size}.png 2>/dev/null
  done
  cp /tmp/campfire.iconset/icon_512x512.png /tmp/campfire.iconset/icon_512x512@2x.png
  iconutil -c icns -o apps/desktop/assets/icon.icns /tmp/campfire.iconset
} || echo "iconutil/convert 미설치 — 임시 .icns 빈 파일 생성 (빌드는 fallback)"

# Windows .ico
which convert && convert -size 256x256 xc:'#0a0a0a' -fill '#f59e0b' -draw "circle 128,128 128,64" apps/desktop/assets/icon.ico 2>/dev/null || touch apps/desktop/assets/icon.ico
```

이 step은 디자이너 자산이 있다면 그대로 복사. 없으면 위 임시 자산 + Phase F 진입 시 정식 자산 교체.

- [ ] **Step 4: Local build (macOS)**

```bash
pnpm --filter @campfire/desktop build:mac
```
Expected: `apps/desktop/out/`에 `Campfire-0.0.0-universal.dmg` + `Campfire-0.0.0-universal-mac.zip` 생성

- [ ] **Step 5: Install + run the .dmg**

```bash
open apps/desktop/out/Campfire-0.0.0-universal.dmg
# Finder에서 Campfire.app을 Applications로 드래그
# Applications/Campfire.app 우클릭 → 열기 (unsigned 첫 실행)
```
Expected: 앱이 실행되어 운영 web을 로드. 다음 실행부터는 우클릭 없이 동작.

- [ ] **Step 6: Verify deep link works in built app**

```bash
open campfire://channel/abc/def
```
Expected: Campfire.app이 열리며 `/channels/abc/def`로 이동 (web에 해당 페이지 redirect)

- [ ] **Step 7: Commit**

```bash
git add apps/desktop/electron-builder.yml apps/desktop/assets/
git commit -m "feat(desktop): electron-builder config for mac universal + win x64"
```

---

## Phase H: Cloudflare R2 + GitHub Actions

### Task H1: Cloudflare R2 bucket setup

**Files:** None (manual cloud setup)

- [ ] **Step 1: Cloudflare R2 bucket 생성**

User가 Cloudflare 계정 owner인지 확인 후:
- Cloudflare Dashboard → R2 → Create bucket
- Name: `campfire-desktop-releases`
- Location: Asia-Pacific (서울 가까운 region)

- [ ] **Step 2: Custom domain 연결 (도메인 확보 후)**

도메인이 `campfire.likelion.net`이라면:
- R2 bucket → Settings → Custom Domains → `desktop.campfire.likelion.net`
- DNS proxy를 Cloudflare에 위임 (이미 Cloudflare nameserver를 쓰면 자동)

도메인 미확보 시: 임시 R2 dev URL (`https://<bucket>.<account>.r2.dev`) 사용 가능

- [ ] **Step 3: Public read 활성화**

bucket → Settings → Public Access → Enable. 무인증 다운로드 허용.

- [ ] **Step 4: API token 발급 (CI 업로드용)**

Cloudflare Dashboard → R2 → Manage R2 API Tokens → Create
- Permissions: Object Read & Write
- Specify Bucket: `campfire-desktop-releases`
- Save: Access Key ID + Secret Access Key + S3 API endpoint URL

(이 secrets는 Phase H2 GitHub Actions에 등록)

- [ ] **Step 5: Document**

`apps/desktop/README.md`에 추가:
```markdown
## 배포 인프라

- **Bucket**: `campfire-desktop-releases` (Cloudflare R2)
- **Public URL**: `https://desktop.campfire.likelion.net/` (도메인 확보 후)
- **Dev URL** (임시): `https://<bucket>.<account>.r2.dev/`
- **CI 업로드**: GitHub Actions → R2 secrets 사용
```

- [ ] **Step 6: Commit (R2 setup은 외부 작업이므로 README만 갱신)**

```bash
git add apps/desktop/README.md
git commit -m "docs(desktop): document Cloudflare R2 release infrastructure"
```

### Task H2: GitHub Actions release workflow

**Files:**
- Create: `.github/workflows/desktop-release.yml`

- [ ] **Step 1: Write workflow**

`.github/workflows/desktop-release.yml`:
```yaml
name: Desktop Release

on:
  push:
    tags:
      - 'desktop-v*.*.*'

env:
  R2_BUCKET: campfire-desktop-releases
  R2_ENDPOINT: ${{ secrets.R2_S3_ENDPOINT }}
  AWS_ACCESS_KEY_ID: ${{ secrets.R2_ACCESS_KEY_ID }}
  AWS_SECRET_ACCESS_KEY: ${{ secrets.R2_SECRET_ACCESS_KEY }}
  AWS_DEFAULT_REGION: auto

jobs:
  build-mac:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - uses: pnpm/action-setup@v4
        with:
          version: 10.33.0
      - name: Install
        run: pnpm install --frozen-lockfile
      - name: Build
        run: pnpm --filter @campfire/desktop build:mac
      - name: Upload to R2
        run: |
          aws s3 cp apps/desktop/out/ s3://${R2_BUCKET}/ \
            --recursive \
            --endpoint-url ${R2_ENDPOINT} \
            --exclude "*" \
            --include "*.dmg" \
            --include "*.zip" \
            --include "latest-mac.yml"

  build-win:
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - uses: pnpm/action-setup@v4
        with:
          version: 10.33.0
      - name: Install
        run: pnpm install --frozen-lockfile
      - name: Build
        run: pnpm --filter @campfire/desktop build:win
      - name: Upload to R2
        shell: bash
        run: |
          aws s3 cp apps/desktop/out/ s3://${R2_BUCKET}/ \
            --recursive \
            --endpoint-url ${R2_ENDPOINT} \
            --exclude "*" \
            --include "*.exe" \
            --include "latest.yml"
```

- [ ] **Step 2: Add secrets to GitHub repo**

GitHub repo → Settings → Secrets → Actions:
- `R2_S3_ENDPOINT` (예: `https://<account>.r2.cloudflarestorage.com`)
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`

- [ ] **Step 3: Test release pipeline (도메인/R2 확보 후)**

```bash
git tag desktop-v0.1.0
git push origin desktop-v0.1.0
```
Expected: GitHub Actions 두 job 실행, R2 bucket에 .dmg/.exe/.yml 업로드

(도메인 확보 전엔 dev R2 URL로 한 번 검증 가능. 진짜 도메인 잡힌 후 prod URL로 갱신)

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/desktop-release.yml
git commit -m "ci(desktop): GitHub Actions release workflow (mac universal + win x64 → R2)"
```

---

## Phase I: 자동 업데이트

### Task I1: electron-updater integration

**Files:**
- Create: `apps/desktop/electron/auto-updater.ts`
- Modify: `apps/desktop/electron/main.ts`

- [ ] **Step 1: Write auto-updater module**

`apps/desktop/electron/auto-updater.ts`:
```typescript
import { autoUpdater } from 'electron-updater';
import { app } from 'electron';

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

export function setupAutoUpdater() {
  // electron-builder.yml의 publish.url을 사용 — feed URL은 자동 도출
  autoUpdater.autoDownload = true;       // silent: 백그라운드 다운로드
  autoUpdater.autoInstallOnAppQuit = true; // 앱 종료 시 자동 적용

  autoUpdater.on('error', (err) => {
    console.error('[auto-updater] error', err.message);
  });

  autoUpdater.on('update-available', (info) => {
    console.log(`[auto-updater] update available: ${info.version}`);
  });

  autoUpdater.on('update-downloaded', (info) => {
    console.log(`[auto-updater] update downloaded: ${info.version}, will apply on next quit`);
  });

  // 시작 시 1회 + 6시간마다 재확인
  app.whenReady().then(() => {
    void autoUpdater.checkForUpdates().catch((e) => console.error('[auto-updater] check failed', e));
    setInterval(() => {
      void autoUpdater.checkForUpdates().catch(() => {});
    }, SIX_HOURS_MS);
  });
}
```

- [ ] **Step 2: Wire into main.ts**

```typescript
import { setupAutoUpdater } from './auto-updater';

// after app.whenReady().then(createWindow), or after app initialization:
setupAutoUpdater();
```

- [ ] **Step 3: Bump version + tag + push (도메인 + R2 확보 후)**

```bash
# apps/desktop/package.json의 version을 0.1.0 → 0.1.1로 bump
# 의미: 첫 사용자가 0.1.0 설치한 후 우리가 0.1.1 release 시 자동 업데이트 검증
```

- [ ] **Step 4: E2E auto-update verification**

기존 사용자가 0.1.0 설치된 상태:
1. CI가 0.1.1 build → R2 업로드
2. 사용자가 데스크톱 앱 시작 (0.1.0)
3. autoUpdater가 R2의 latest-mac.yml fetch → 0.1.1 발견
4. 백그라운드 다운로드 완료
5. 사용자가 앱 종료
6. 다음 실행 시 0.1.1로 자동 적용

DevTools console + 로그에서:
```
[auto-updater] update available: 0.1.1
[auto-updater] update downloaded: 0.1.1, will apply on next quit
```

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/electron/auto-updater.ts apps/desktop/electron/main.ts
git commit -m "feat(desktop): silent auto-update via electron-updater + R2"
```

---

## Phase J: /download 페이지 + E2E + README

### Task J1: /download page

**Files:**
- Create: `apps/web/src/app/download/page.tsx`
- Create: `apps/web/src/app/download/_lib.ts`
- Create: `apps/web/src/app/download/_lib.test.ts`

- [ ] **Step 1: Write the failing test**

`apps/web/src/app/download/_lib.test.ts`:
```typescript
import { describe, it, expect } from 'vitest';
import { detectPlatform, getDownloadUrl } from './_lib';

describe('detectPlatform', () => {
  it('detects mac from User-Agent', () => {
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('mac');
  });
  it('detects win from User-Agent', () => {
    expect(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('win');
  });
  it('returns unknown otherwise', () => {
    expect(detectPlatform('Mozilla/5.0 (Linux; Android 12)')).toBe('unknown');
  });
});

describe('getDownloadUrl', () => {
  const BASE = 'https://desktop.campfire.likelion.net';
  it('mac url', () => {
    expect(getDownloadUrl('mac', BASE)).toBe(`${BASE}/Campfire-latest-universal.dmg`);
  });
  it('win url', () => {
    expect(getDownloadUrl('win', BASE)).toBe(`${BASE}/Campfire-Setup-latest.exe`);
  });
  it('returns null for unknown', () => {
    expect(getDownloadUrl('unknown', BASE)).toBe(null);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
pnpm --filter @campfire/web test src/app/download/_lib.test.ts 2>&1 | tail -10
```
Expected: FAIL with "Cannot find module './_lib'"

- [ ] **Step 3: Write the lib**

`apps/web/src/app/download/_lib.ts`:
```typescript
export type Platform = 'mac' | 'win' | 'unknown';

export function detectPlatform(userAgent: string): Platform {
  if (/macintosh|mac os x/i.test(userAgent)) return 'mac';
  if (/windows/i.test(userAgent)) return 'win';
  return 'unknown';
}

export function getDownloadUrl(platform: Platform, baseUrl: string): string | null {
  if (platform === 'mac') return `${baseUrl}/Campfire-latest-universal.dmg`;
  if (platform === 'win') return `${baseUrl}/Campfire-Setup-latest.exe`;
  return null;
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
pnpm --filter @campfire/web test src/app/download/_lib.test.ts 2>&1 | tail -10
```
Expected: 6 tests pass

- [ ] **Step 5: Write the page**

`apps/web/src/app/download/page.tsx`:
```typescript
import { headers } from 'next/headers';
import Link from 'next/link';
import { detectPlatform, getDownloadUrl, type Platform } from './_lib';

const DESKTOP_RELEASE_URL = process.env.NEXT_PUBLIC_DESKTOP_RELEASE_URL ?? 'https://desktop.campfire.likelion.net';

const PLATFORM_LABEL: Record<Platform, string> = {
  mac: 'macOS',
  win: 'Windows',
  unknown: '플랫폼 자동 감지 실패',
};

export const dynamic = 'force-dynamic';

export default async function DownloadPage() {
  const ua = (await headers()).get('user-agent') ?? '';
  const platform = detectPlatform(ua);
  const url = getDownloadUrl(platform, DESKTOP_RELEASE_URL);

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-bold text-white">캠프파이어 데스크톱 앱</h1>
      <p className="mt-3 text-zinc-400">
        브라우저보다 빠르고 안정적으로 캠프파이어를 사용하세요. OS 알림, 빠른 실행, 자동 업데이트 지원.
      </p>

      <div className="mt-10 rounded-lg border border-zinc-800 bg-zinc-900 p-6">
        <p className="text-sm text-zinc-500">감지된 플랫폼</p>
        <p className="mt-1 text-lg text-white">{PLATFORM_LABEL[platform]}</p>

        {url ? (
          <a
            href={url}
            className="mt-6 inline-block rounded bg-amber-500 px-6 py-3 font-semibold text-zinc-950 hover:bg-amber-400"
          >
            지금 다운로드
          </a>
        ) : (
          <p className="mt-6 text-zinc-400">
            플랫폼 자동 감지에 실패했습니다. 아래 직접 링크에서 선택하세요.
          </p>
        )}
      </div>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <a
          href={`${DESKTOP_RELEASE_URL}/Campfire-latest-universal.dmg`}
          className="rounded-lg border border-zinc-800 bg-zinc-900 p-4 text-zinc-300 hover:border-zinc-700"
        >
          macOS .dmg<br />
          <span className="text-sm text-zinc-500">Intel + Apple Silicon</span>
        </a>
        <a
          href={`${DESKTOP_RELEASE_URL}/Campfire-Setup-latest.exe`}
          className="rounded-lg border border-zinc-800 bg-zinc-900 p-4 text-zinc-300 hover:border-zinc-700"
        >
          Windows .exe<br />
          <span className="text-sm text-zinc-500">x64</span>
        </a>
      </div>

      <details className="mt-8 text-sm text-zinc-400">
        <summary className="cursor-pointer">처음 macOS에서 실행할 때</summary>
        <ol className="ml-5 mt-3 list-decimal space-y-1">
          <li>응용 프로그램 폴더에서 Campfire 우클릭</li>
          <li>"열기" 선택 (cmd+더블클릭 X — 우클릭 필수)</li>
          <li>"개발자가 확인되지 않았습니다" 다이얼로그에서 "열기" 클릭</li>
          <li>다음 실행부터는 자연스럽게 작동합니다</li>
        </ol>
        <p className="mt-3">
          ⚠️ 이 단계는 코드 서명을 도입하면 사라집니다 (Phase 2).
        </p>
      </details>

      <p className="mt-12 text-center text-xs text-zinc-600">
        <Link href="/login" className="hover:text-zinc-400">← 웹 버전으로 돌아가기</Link>
      </p>
    </main>
  );
}
```

- [ ] **Step 6: Verify**

```bash
pnpm --filter @campfire/web dev
```
Browser → http://localhost:3000/download → 페이지 정상 렌더, OS 자동 감지 라벨 표시

- [ ] **Step 7: Add env var to .env.example**

`apps/web/.env.example`에 추가 (이 파일이 있다면; 없으면 skip):
```
# 데스크톱 앱 release URL (Cloudflare R2 public)
NEXT_PUBLIC_DESKTOP_RELEASE_URL=https://desktop.campfire.likelion.net
```

- [ ] **Step 8: Commit**

```bash
git add apps/web/src/app/download/page.tsx apps/web/src/app/download/_lib.ts apps/web/src/app/download/_lib.test.ts
git commit -m "feat(web): /download page with OS-detection + platform-specific links"
```

### Task J2: E2E scenario verification (도메인 확보 후)

**Files:** None (manual checklist)

이 task는 도메인 확보 + R2 셋업 + 실 release 후에 진행. 그 전엔 dev URL로 부분 검증.

- [ ] **Step 1: 운영 시나리오 1 — 첫 사용자**

1. 다른 PC에서 `https://campfire.likelion.net/download` 접속
2. OS 자동 감지 확인
3. 다운로드 → 설치
4. 첫 실행 (macOS는 우클릭→열기)
5. NextAuth 로그인 → 채널 진입 확인

체크: 페이지 정상, 다운로드 정상, 첫 로그인 성공

- [ ] **Step 2: 시나리오 2 — 자동 로그인 (재실행)**

1. 앱 종료 (cmd+Q)
2. 다시 실행
3. 로그인 화면 거치지 않고 채널 페이지 진입

체크: cookie 영속화 작동

- [ ] **Step 3: 시나리오 3 — OS 알림**

1. 데스크톱 앱을 백그라운드로 (cmd+H 또는 다른 앱으로 포커스 이동)
2. 다른 브라우저에서 다른 계정으로 메시지 전송
3. OS 알림 표시
4. 알림 클릭 → 데스크톱 앱 복귀 + 해당 채널로 이동

체크: 알림 발송, 클릭 라우팅, 창 복귀

- [ ] **Step 4: 시나리오 4 — 딥링크**

1. 데스크톱 앱 종료된 상태
2. 외부 링크 (이메일/슬랙) `campfire://channel/<classId>/<channelId>` 클릭
3. 데스크톱 앱 시작 → 해당 채널 진입

체크: protocol handler, 첫 실행 시 URL 전달

- [ ] **Step 5: 시나리오 5 — Single-instance lock**

1. 데스크톱 앱 실행 중
2. Finder에서 Campfire.app 더블클릭 (두 번째 실행 시도)
3. 두 번째 인스턴스 안 뜸. 첫 창이 포커스됨

체크: lock 작동

- [ ] **Step 6: 시나리오 6 — Auto-update**

1. 앱 v0.1.0 설치된 상태
2. 우리가 v0.1.1 release (tag push → CI → R2 업로드)
3. 사용자 앱 재시작 → 백그라운드 다운로드
4. 다시 종료 → 다시 실행
5. v0.1.1로 자동 교체

체크: silent update 흐름

- [ ] **Step 7: 시나리오 7 — Badge**

1. 데스크톱 앱 백그라운드
2. unread 메시지 도착
3. macOS dock 또는 Windows taskbar에 빨간 배지

체크: badge IPC

- [ ] **Step 8: 시나리오 8 — 비디오 (LiveKit)**

1. 강의실 / 음성 채널 진입
2. 카메라/마이크 OS 권한 prompt (첫 1회)
3. 권한 허용 → 비디오 통화 시작
4. 다른 사용자와 음성/영상 송수신

체크: WebRTC + 카메라/마이크 정상

- [ ] **Step 9: 발견된 이슈 정리 + 후속 fix**

검증 중 발견한 모든 이슈를 ESCALATION.md 또는 별 이슈로 기록. 핫픽스 또는 Phase 2 백로그.

- [ ] **Step 10: Final README 갱신**

`apps/desktop/README.md`에 운영 섹션 추가:
```markdown
## 사용자 다운로드

`https://campfire.likelion.net/download` (운영 web)에서 OS 감지 + 직접 링크.

## 개발자: 새 release

```bash
# version bump
# apps/desktop/package.json의 version 수정 (예: 0.1.1 → 0.1.2)

# tag + push
git tag desktop-v0.1.2
git push origin desktop-v0.1.2
```

GitHub Actions가 빌드 + R2 업로드. 사용자는 다음 실행 시 자동 업데이트.
```

- [ ] **Step 11: Commit**

```bash
git add apps/desktop/README.md
git commit -m "docs(desktop): operational scenarios + release procedure"
```

---

## Self-Review

✅ **Spec coverage check**:
- §3 architecture → Phase A~C (scaffolding + IPC) + Phase G (build)
- §4 project structure → Task A1
- §5 IPC boundary → Tasks C1, C2 (preload + contextBridge)
- §6 auth flow → Task B2 (cookie verification)
- §7.1 OS notifications → Tasks D1, D2, D3
- §7.2 deep link → Tasks E1, E2
- §7.3 badge → Tasks F1, F2
- §8 auto-update → Task I1, I2 (E2E in J2)
- §9 build & distribution → Phase G + Phase H
- §10 out of scope → 명시되어 있음, plan에서 추가 작업 0
- §11 success criteria → Task J2 시나리오 1~7
- §12 risks → 도메인 prerequisite Phase H/J에 반영, single-instance Task E1, cookie SameSite Task B2 검증

✅ **Placeholder scan**: TBD/TODO 없음. 모든 step에 코드 또는 명령. Phase D3는 "identified file" placeholder가 의도적 (web 코드 구조에 따라 다른 위치) — 단계 1의 grep 결과로 결정.

✅ **Type consistency**: 
- `IPC_CHANNELS` 객체 → `ipc.ts` 정의, `preload.ts`/`main.ts`에서 import
- `NotifyArgs`/`NotifyPayload` → `ipc.ts` 정의, preload + main + web hook 모두 같은 shape
- `CampfireDesktopAPI` (web) ↔ `contextBridge.exposeInMainWorld('campfireDesktop', ...)` (preload) — 메서드 시그니처 일치 확인됨
- `parseDeepLink` → URL 형식 통일

---

## Execution Handoff

**Plan complete and saved to `docs/superpowers/plans/2026-05-10-desktop-app.md`.**

Two execution options:

**1. Subagent-Driven (recommended)** — I dispatch a fresh subagent per task, review between tasks, fast iteration. 22 tasks across 10 phases.

**2. Inline Execution** — Execute tasks in this session using executing-plans, batch with checkpoints. 

도메인 확보 전까지는 Phase A~G만 진행 가능 (~7일). Phase H~J는 도메인 + R2 + Cloudflare 셋업 후 (~3일). 어느 쪽?
