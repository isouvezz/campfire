# Campfire Desktop App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a production macOS+Windows desktop app that wraps `campfire.likelion.net` in a hardened Electron shell with first-class LiveKit video (camera + screen share), full native integrations (tray, badge, notifications, `campfire://` deep links, auto-launch), code signing + notarization, and auto-update.

**Architecture:** Discord/Slack-style **remote shell** — a single `BrowserWindow` loads the production web app over a persistent session partition (so login survives restarts). A sandboxed preload exposes a minimal `window.campfireDesktop` bridge. The web app reuses its existing UI/LiveKit/notification code unchanged; a small additive `desktop-bridge.ts` wires unread-badge, native-notification navigation, and deep-link routing. The desktop app rarely redeploys — the web app updates independently.

**Tech Stack:** Electron 33+, electron-builder, electron-updater, electron-window-state, esbuild (bundle main+preload), TypeScript strict, vitest (pure-logic unit tests), GitHub Actions (mac+win build matrix). Monorepo: Turborepo + pnpm workspace under `apps/desktop/`.

**Conventions:** This repo bans `any`/`@ts-ignore`, direct `localStorage`/env access (use wrappers/config), and requires Conventional Commits with a **non-uppercase-Latin subject start** (use Korean or lowercase — commitlint rejects `feat: Add…`). Never push to `main` directly; this plan's branch is `feature/desktop-app`.

**Prerequisite (parallel, non-engineering — START NOW):** Apple Developer Program enrollment ($99/yr) → Developer ID Application cert + notarization API key; Windows OV code-signing cert. These gate P2. Engineering P0/P1 proceed without them.

---

## File Structure

**New workspace `apps/desktop/`:**
- `package.json` — Electron app manifest, scripts, deps
- `tsconfig.json` — TS strict config for main+preload
- `build.mjs` — esbuild bundler (main → `dist/main.js`, preload → `dist/preload.js`)
- `vitest.config.ts` — unit tests for pure logic
- `electron-builder.yml` — packaging/signing/publish config
- `build/entitlements.mac.plist` — hardened-runtime + media entitlements
- `build/icon.icns`, `build/icon.ico`, `build/icon.png` — app icons
- `src/main/index.ts` — bootstrap, single-instance lock, lifecycle, deep-link bootstrap
- `src/main/config.ts` — app URL + allowed origins (env-overridable)
- `src/main/url-allow.ts` — pure: is-in-app-navigation predicate (**unit tested**)
- `src/main/deeplink-parse.ts` — pure: parse `campfire://` URL → route (**unit tested**)
- `src/main/window.ts` — BrowserWindow creation + window-state persistence
- `src/main/session.ts` — persistent partition + media permission handler
- `src/main/screenshare.ts` — `setDisplayMediaRequestHandler` (system picker + fallback)
- `src/main/tray.ts` — tray icon + menu + close-to-tray
- `src/main/badge.ts` — IPC `setBadge` → dock/taskbar badge
- `src/main/notifications.ts` — notification activation → focus + navigate
- `src/main/deeplink.ts` — protocol registration + dispatch (uses `deeplink-parse`)
- `src/main/menu.ts` — application menu
- `src/main/updater.ts` — electron-updater wiring + UX
- `src/main/autolaunch.ts` — login-item toggle
- `src/main/ipc.ts` — IPC channel name constants (shared main↔preload)
- `src/preload/bridge.ts` — contextBridge `window.campfireDesktop`
- `src/renderer/error.html` — offline/unreachable fallback page

**Additive in `apps/web/`:**
- `src/lib/desktop-bridge.ts` — `isDesktop()`, `pushBadge()`, deep-link/notification nav (**unit tested**)
- `src/lib/desktop-bridge.test.ts`

**CI:**
- `.github/workflows/desktop-release.yml` — build+sign+notarize+publish matrix

---

# PHASE P0 — Shell + Video

### Task 1: Scaffold `apps/desktop` workspace

**Files:**
- Create: `apps/desktop/package.json`
- Create: `apps/desktop/tsconfig.json`
- Create: `apps/desktop/build.mjs`
- Create: `apps/desktop/.gitignore`

- [ ] **Step 1: Create `apps/desktop/package.json`**

```json
{
  "name": "@campfire/desktop",
  "version": "0.1.0",
  "private": true,
  "description": "Campfire desktop app (Electron shell)",
  "main": "dist/main.js",
  "scripts": {
    "build": "node build.mjs",
    "dev": "node build.mjs && electron dist/main.js",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "pack": "pnpm build && electron-builder --dir",
    "dist": "pnpm build && electron-builder"
  },
  "dependencies": {
    "electron-updater": "^6.3.9",
    "electron-window-state": "^5.0.3"
  },
  "devDependencies": {
    "electron": "^33.2.0",
    "electron-builder": "^25.1.8",
    "esbuild": "^0.24.0",
    "typescript": "^5.6.0",
    "vitest": "^3.2.4"
  }
}
```

- [ ] **Step 2: Create `apps/desktop/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "CommonJS",
    "moduleResolution": "Node",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "types": ["node", "vitest/globals"],
    "outDir": "dist"
  },
  "include": ["src/**/*.ts"]
}
```

- [ ] **Step 3: Create `apps/desktop/build.mjs`** (bundles main + preload to CJS; sandbox preloads must be a single bundled CJS file)

```js
import { build } from 'esbuild';

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron', 'electron-updater', 'electron-window-state'],
  sourcemap: true,
  logLevel: 'info',
};

await build({ ...common, entryPoints: ['src/main/index.ts'], outfile: 'dist/main.js' });
// preload: keep electron external; everything else bundled inline for sandbox compatibility
await build({
  ...common,
  entryPoints: ['src/preload/bridge.ts'],
  outfile: 'dist/preload.js',
  external: ['electron'],
});
```

- [ ] **Step 4: Create `apps/desktop/.gitignore`**

```
dist/
release/
node_modules/
```

- [ ] **Step 5: Install + verify build scaffolding**

Run: `pnpm install && pnpm --filter @campfire/desktop build`
Expected: esbuild prints two output lines; `apps/desktop/dist/main.js` and `dist/preload.js` do NOT yet exist as source — build will FAIL with "Could not resolve src/main/index.ts". This is expected until Task 2/5 create entrypoints.

- [ ] **Step 6: Create minimal placeholder entrypoints so build passes, then commit**

Create `apps/desktop/src/main/index.ts`:
```ts
// placeholder — replaced in Task 2
console.log('campfire desktop boot');
```
Create `apps/desktop/src/preload/bridge.ts`:
```ts
// placeholder — replaced in Task 5
export {};
```
Run: `pnpm --filter @campfire/desktop build` → Expected: PASS, `dist/main.js` exists.

```bash
git add apps/desktop/package.json apps/desktop/tsconfig.json apps/desktop/build.mjs apps/desktop/.gitignore apps/desktop/src
git commit -m "chore(desktop): apps/desktop 워크스페이스 스캐폴딩"
```

---

### Task 2: App config + URL allowlist (pure, TDD)

**Files:**
- Create: `apps/desktop/src/main/config.ts`
- Create: `apps/desktop/src/main/url-allow.ts`
- Test: `apps/desktop/src/main/url-allow.test.ts`
- Create: `apps/desktop/vitest.config.ts`

- [ ] **Step 1: Create `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { environment: 'node', globals: true } });
```

- [ ] **Step 2: Create `config.ts`** (env-overridable app URL + allowed origins)

```ts
const DEFAULT_APP_URL = 'https://campfire.likelion.net';

/** 로드할 앱 URL. 빌드/실행 시 CAMPFIRE_APP_URL로 staging/local 전환. */
export const APP_URL = process.env['CAMPFIRE_APP_URL'] ?? DEFAULT_APP_URL;

/** in-app 네비게이션을 허용할 origin 집합(이외는 외부 브라우저). */
export const ALLOWED_ORIGINS: readonly string[] = [new URL(APP_URL).origin];

/** 커스텀 프로토콜 scheme. */
export const PROTOCOL = 'campfire';
```

- [ ] **Step 3: Write the failing test `url-allow.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { isInAppUrl } from './url-allow';

const ALLOWED = ['https://campfire.likelion.net'];

describe('isInAppUrl', () => {
  it('같은 origin은 in-app', () => {
    expect(isInAppUrl('https://campfire.likelion.net/c/x/chat/y', ALLOWED)).toBe(true);
  });
  it('다른 origin(외부 링크)은 false', () => {
    expect(isInAppUrl('https://evil.com', ALLOWED)).toBe(false);
    expect(isInAppUrl('https://google.com/search', ALLOWED)).toBe(false);
  });
  it('http 다운그레이드/서브도메인 위장 거부', () => {
    expect(isInAppUrl('http://campfire.likelion.net', ALLOWED)).toBe(false);
    expect(isInAppUrl('https://campfire.likelion.net.evil.com', ALLOWED)).toBe(false);
  });
  it('malformed/비-http는 false', () => {
    expect(isInAppUrl('javascript:alert(1)', ALLOWED)).toBe(false);
    expect(isInAppUrl('not a url', ALLOWED)).toBe(false);
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `pnpm --filter @campfire/desktop test`
Expected: FAIL — `isInAppUrl is not a function`.

- [ ] **Step 5: Implement `url-allow.ts`**

```ts
/** url이 허용 origin에 속하는 http(s) 네비게이션인지(=in-app 유지) 판정. */
export function isInAppUrl(url: string, allowedOrigins: readonly string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  return allowedOrigins.includes(parsed.origin);
}
```

- [ ] **Step 6: Run test to verify it passes + commit**

Run: `pnpm --filter @campfire/desktop test` → Expected: PASS (4 tests).
```bash
git add apps/desktop/src/main/config.ts apps/desktop/src/main/url-allow.ts apps/desktop/src/main/url-allow.test.ts apps/desktop/vitest.config.ts
git commit -m "feat(desktop): 앱 config + in-app URL 화이트리스트(단위테스트)"
```

---

### Task 3: Window + window-state persistence

**Files:**
- Create: `apps/desktop/src/main/window.ts`

- [ ] **Step 1: Implement `window.ts`**

```ts
import { BrowserWindow, shell } from 'electron';
import path from 'node:path';
import windowStateKeeper from 'electron-window-state';
import { APP_URL, ALLOWED_ORIGINS } from './config';
import { isInAppUrl } from './url-allow';

let mainWindow: BrowserWindow | null = null;

export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

export function createMainWindow(): BrowserWindow {
  const state = windowStateKeeper({ defaultWidth: 1280, defaultHeight: 800 });

  mainWindow = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 940,
    minHeight: 600,
    backgroundColor: '#1e1f22',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      partition: 'persist:campfire',
    },
  });

  state.manage(mainWindow);
  mainWindow.once('ready-to-show', () => mainWindow?.show());

  // 외부(비-Campfire) 링크는 기본 브라우저로, 같은 origin은 in-app 유지.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!isInAppUrl(url, ALLOWED_ORIGINS)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isInAppUrl(url, ALLOWED_ORIGINS)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  void mainWindow.loadURL(APP_URL);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  return mainWindow;
}

/** 창을 복원·포커스(딥링크/2차 기동/알림 클릭 공용). */
export function focusMainWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @campfire/desktop typecheck` → Expected: PASS.
*(Window behavior is verified end-to-end in Task 8's manual launch.)*

- [ ] **Step 3: Commit**

```bash
git add apps/desktop/src/main/window.ts
git commit -m "feat(desktop): 메인 창 + 창 상태 지속 + 외부링크 핸들링"
```

---

### Task 4: Session partition + media permission handler

**Files:**
- Create: `apps/desktop/src/main/session.ts`

- [ ] **Step 1: Implement `session.ts`**

```ts
import { session } from 'electron';
import { ALLOWED_ORIGINS } from './config';

/**
 * persist:campfire 파티션의 권한 핸들러 설정.
 * 카메라/마이크/디스플레이 캡처는 신뢰 origin(Campfire)에만 허용(LiveKit 화상).
 */
export function configureSessionPermissions(): void {
  const ses = session.fromPartition('persist:campfire');

  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents?.getURL() ?? '';
    let origin = '';
    try {
      origin = new URL(url).origin;
    } catch {
      origin = '';
    }
    const trusted = ALLOWED_ORIGINS.includes(origin);
    const mediaPerms = ['media', 'display-capture', 'notifications'];
    callback(trusted && mediaPerms.includes(permission));
  });

  // 동기 체크 경로(getUserMedia 사전 점검 등)도 동일 정책.
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    const trusted = ALLOWED_ORIGINS.includes(requestingOrigin);
    return trusted && ['media', 'display-capture', 'notifications'].includes(permission);
  });
}
```

- [ ] **Step 2: Typecheck + commit**

Run: `pnpm --filter @campfire/desktop typecheck` → Expected: PASS.
```bash
git add apps/desktop/src/main/session.ts
git commit -m "feat(desktop): 영속 세션 파티션 + 미디어 권한 핸들러"
```

---

### Task 5: Preload bridge + IPC channel constants

**Files:**
- Create: `apps/desktop/src/main/ipc.ts`
- Modify: `apps/desktop/src/preload/bridge.ts` (replace placeholder)

- [ ] **Step 1: Create `ipc.ts`** (single source of channel names, shared main↔preload)

```ts
export const IPC = {
  setBadge: 'campfire:set-badge',
  deepLink: 'campfire:deep-link',
  notificationActivated: 'campfire:notification-activated',
  focusAndNavigate: 'campfire:focus-and-navigate',
} as const;
```

- [ ] **Step 2: Implement `preload/bridge.ts`**

```ts
import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../main/ipc';

const api = {
  isDesktop: true as const,
  appVersion: process.env['CAMPFIRE_APP_VERSION'] ?? '',
  /** 웹 → 메인: 미읽음 수 네이티브 뱃지. */
  setBadge(count: number): void {
    ipcRenderer.send(IPC.setBadge, Math.max(0, Math.floor(count)));
  },
  /** 메인 → 웹: campfire:// 딥링크 도착(라우팅 경로 전달). */
  onDeepLink(cb: (path: string) => void): void {
    ipcRenderer.on(IPC.deepLink, (_e, p: string) => cb(p));
  },
  /** 메인 → 웹: 네이티브 알림 클릭(해당 경로로 네비). */
  onNotificationActivated(cb: (path: string) => void): void {
    ipcRenderer.on(IPC.notificationActivated, (_e, p: string) => cb(p));
  },
};

export type CampfireDesktopApi = typeof api;
contextBridge.exposeInMainWorld('campfireDesktop', api);
```

- [ ] **Step 3: Build + typecheck + commit**

Run: `pnpm --filter @campfire/desktop build && pnpm --filter @campfire/desktop typecheck` → Expected: PASS, `dist/preload.js` bundled.
```bash
git add apps/desktop/src/main/ipc.ts apps/desktop/src/preload/bridge.ts
git commit -m "feat(desktop): preload contextBridge(window.campfireDesktop) + IPC 상수"
```

---

### Task 6: Screen share handler (system picker + desktopCapturer fallback)

**Files:**
- Create: `apps/desktop/src/main/screenshare.ts`

- [ ] **Step 1: Implement `screenshare.ts`**

```ts
import { session, desktopCapturer, type Session } from 'electron';

/**
 * getDisplayMedia 처리. macOS 15+/지원 Chromium은 OS 네이티브 피커(useSystemPicker),
 * 미지원 환경은 desktopCapturer로 첫 화면 폴백(커스텀 피커는 P1 후속에서 렌더러 UI로 확장).
 */
export function configureScreenShare(): void {
  const ses: Session = session.fromPartition('persist:campfire');

  ses.setDisplayMediaRequestHandler(
    (_request, callback) => {
      desktopCapturer.getSources({ types: ['screen', 'window'] }).then((sources) => {
        const screen = sources.find((s) => s.id.startsWith('screen:')) ?? sources[0];
        callback(screen ? { video: screen } : {});
      });
    },
    // macOS에서 가능하면 OS 네이티브 SCContentSharingPicker 사용(소스 선택 UI).
    { useSystemPicker: true },
  );
}
```

- [ ] **Step 2: Typecheck + commit**

Run: `pnpm --filter @campfire/desktop typecheck` → Expected: PASS.
*(Note: `useSystemPicker` 가용 시 OS 피커가 뜨고, 아니면 위 콜백 폴백이 동작. P0 verification에서 실측.)*
```bash
git add apps/desktop/src/main/screenshare.ts
git commit -m "feat(desktop): 화면공유 핸들러(시스템 피커 + desktopCapturer 폴백)"
```

---

### Task 7: macOS entitlements + usage descriptions

**Files:**
- Create: `apps/desktop/build/entitlements.mac.plist`

- [ ] **Step 1: Create `entitlements.mac.plist`** (hardened runtime + media)

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.cs.allow-jit</key><true/>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key><true/>
  <key>com.apple.security.device.audio-input</key><true/>
  <key>com.apple.security.device.camera</key><true/>
  <key>com.apple.security.network.client</key><true/>
</dict>
</plist>
```

- [ ] **Step 2: Commit** (Info.plist usage strings are set via electron-builder in Task 15)

```bash
git add apps/desktop/build/entitlements.mac.plist
git commit -m "chore(desktop): macOS hardened-runtime + 카메라/마이크 entitlements"
```

---

### Task 8: Wire main entry + P0 end-to-end video verification

**Files:**
- Modify: `apps/desktop/src/main/index.ts` (replace placeholder)

- [ ] **Step 1: Implement `index.ts`** (bootstrap order: single-instance → permissions → window)

```ts
import { app } from 'electron';
import { createMainWindow, focusMainWindow } from './window';
import { configureSessionPermissions } from './session';
import { configureScreenShare } from './screenshare';

// 단일 인스턴스 — 2차 기동은 기존 창 포커스(딥링크는 Task 10에서 처리).
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => focusMainWindow());

  app.whenReady().then(() => {
    configureSessionPermissions();
    configureScreenShare();
    createMainWindow();

    app.on('activate', () => {
      if (!require('electron').BrowserWindow.getAllWindows().length) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
```

- [ ] **Step 2: Build + launch**

Run: `pnpm --filter @campfire/desktop dev`
Expected: window opens, loads campfire.likelion.net login page.

- [ ] **Step 3: MANUAL VERIFY — login persistence**

1. Log in (email/password test account). 2. Quit app (Cmd+Q / close). 3. Relaunch `pnpm --filter @campfire/desktop dev`.
Expected: still logged in (session partition persisted the NextAuth cookie).

- [ ] **Step 4: MANUAL VERIFY — LiveKit camera + screen share**

1. Join a video room. 2. Enable camera → grant OS camera permission → your video appears.
3. Start screen share → OS picker (macOS) or fallback screen → remote sees your screen.
Expected: both work. On macOS first screen-share, grant Screen Recording permission in System Settings → Privacy, then relaunch and retry.
**If screen share fails on macOS:** confirm `useSystemPicker` support on the OS version; if unsupported, the P1 custom picker (renderer UI listing `desktopCapturer.getSources()` thumbnails) is required — note it and continue.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/main/index.ts
git commit -m "feat(desktop): 메인 부트스트랩 + 단일 인스턴스 — P0 셸·화상 동작"
```

---

# PHASE P1 — Native Integrations

### Task 9: Application menu

**Files:**
- Create: `apps/desktop/src/main/menu.ts`
- Modify: `apps/desktop/src/main/index.ts` (call `buildAppMenu()` in whenReady)

- [ ] **Step 1: Implement `menu.ts`**

```ts
import { Menu, app, shell } from 'electron';
import { focusMainWindow } from './window';

export function buildAppMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Campfire 웹에서 열기', click: () => void shell.openExternal('https://campfire.likelion.net') },
        { label: `버전 ${app.getVersion()}`, enabled: false },
      ],
    },
  ];
  void focusMainWindow; // 메뉴 단축키 확장 지점
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
```

- [ ] **Step 2: Call it** — in `index.ts` whenReady, add `buildAppMenu();` after `createMainWindow();` and `import { buildAppMenu } from './menu';`

- [ ] **Step 3: Build + typecheck + commit**

Run: `pnpm --filter @campfire/desktop build && pnpm --filter @campfire/desktop typecheck` → PASS.
```bash
git add apps/desktop/src/main/menu.ts apps/desktop/src/main/index.ts
git commit -m "feat(desktop): 앱 메뉴(mac 메뉴바 + 표준 편집/뷰/윈도우)"
```

---

### Task 10: Tray + close-to-tray

**Files:**
- Create: `apps/desktop/src/main/tray.ts`
- Modify: `apps/desktop/src/main/index.ts` (init tray; intercept close)
- Modify: `apps/desktop/src/main/window.ts` (emit close→hide when tray active)

- [ ] **Step 1: Implement `tray.ts`**

```ts
import { Tray, Menu, app, nativeImage } from 'electron';
import path from 'node:path';
import { focusMainWindow } from './window';

let tray: Tray | null = null;

export function createTray(): void {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png')).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setToolTip('Campfire');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '열기', click: () => focusMainWindow() },
      { type: 'separator' },
      { label: '종료', click: () => { app.exit(0); } },
    ]),
  );
  tray.on('click', () => focusMainWindow());
}
```

- [ ] **Step 2: Close-to-tray** — in `window.ts` `createMainWindow`, add before `loadURL`:

```ts
  mainWindow.on('close', (event) => {
    // 명시적 종료(app.isQuitting)가 아니면 트레이로 최소화.
    if (!(app as unknown as { isQuitting?: boolean }).isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
```
Add `import { app } from 'electron';` to window.ts. Set `(app as any).isQuitting = true` in tray "종료" handler and in `before-quit`.

- [ ] **Step 3: Init** — in `index.ts` whenReady add `createTray();` + `import { createTray } from './tray';`, and `app.on('before-quit', () => { (app as unknown as { isQuitting?: boolean }).isQuitting = true; });`

- [ ] **Step 4: Build + MANUAL VERIFY + commit**

Run `pnpm --filter @campfire/desktop dev` → close window → app stays in tray → tray click reopens → tray 종료 quits.
```bash
git add apps/desktop/src/main/tray.ts apps/desktop/src/main/window.ts apps/desktop/src/main/index.ts
git commit -m "feat(desktop): 시스템 트레이 + 닫기→트레이 최소화"
```

---

### Task 11: Deep-link URL parsing (pure, TDD)

**Files:**
- Create: `apps/desktop/src/main/deeplink-parse.ts`
- Test: `apps/desktop/src/main/deeplink-parse.test.ts`

- [ ] **Step 1: Write the failing test `deeplink-parse.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { parseDeepLink } from './deeplink-parse';

describe('parseDeepLink', () => {
  it('SSO 핸드오프: 토큰을 web 경로로 변환', () => {
    expect(parseDeepLink('campfire://sso/likelion?t=abc.def.ghi')).toEqual({
      kind: 'sso',
      webPath: '/sso/likelion?t=abc.def.ghi',
    });
  });
  it('채널 입장 딥링크', () => {
    expect(parseDeepLink('campfire://c/cls-1/chat/ch-2')).toEqual({
      kind: 'navigate',
      webPath: '/c/cls-1/chat/ch-2',
    });
  });
  it('scheme 불일치/malformed → null', () => {
    expect(parseDeepLink('https://campfire.likelion.net/x')).toBeNull();
    expect(parseDeepLink('campfire://')).toEqual({ kind: 'navigate', webPath: '/' });
    expect(parseDeepLink('garbage')).toBeNull();
  });
  it('경로 순회/외부 호스트 주입 방어(상대경로만)', () => {
    expect(parseDeepLink('campfire://evil.com/x')?.webPath.startsWith('/')).toBe(true);
  });
});
```

- [ ] **Step 2: Run test → FAIL** (`parseDeepLink is not a function`)

Run: `pnpm --filter @campfire/desktop test`

- [ ] **Step 3: Implement `deeplink-parse.ts`**

```ts
import { PROTOCOL } from './config';

export interface DeepLinkRoute {
  kind: 'sso' | 'navigate';
  /** 항상 '/'로 시작하는 상대 경로 — APP_URL에 안전하게 append. */
  webPath: string;
}

/** campfire://... URL을 web 상대경로로 변환. scheme 불일치/파싱 실패면 null. */
export function parseDeepLink(raw: string): DeepLinkRoute | null {
  if (!raw.startsWith(`${PROTOCOL}://`)) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  // campfire://sso/likelion?t=… → host='sso', pathname='/likelion'
  const segments = [u.hostname, u.pathname.replace(/^\/+/, '')].filter(Boolean).join('/');
  const webPath = '/' + segments + (u.search ?? '');
  if (u.hostname === 'sso') return { kind: 'sso', webPath };
  return { kind: 'navigate', webPath };
}
```

- [ ] **Step 4: Run test → PASS + commit**

Run: `pnpm --filter @campfire/desktop test` → Expected: PASS (4 tests).
```bash
git add apps/desktop/src/main/deeplink-parse.ts apps/desktop/src/main/deeplink-parse.test.ts
git commit -m "feat(desktop): campfire:// 딥링크 파싱(단위테스트)"
```

---

### Task 12: Deep-link protocol registration + dispatch

**Files:**
- Create: `apps/desktop/src/main/deeplink.ts`
- Modify: `apps/desktop/src/main/index.ts`
- Modify: `apps/desktop/electron-builder.yml` (protocols — created in Task 15; note here)

- [ ] **Step 1: Implement `deeplink.ts`**

```ts
import { app } from 'electron';
import { PROTOCOL, APP_URL } from './config';
import { parseDeepLink } from './deeplink-parse';
import { getMainWindow, focusMainWindow, createMainWindow } from './window';
import { IPC } from './ipc';

export function registerProtocol(): void {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [process.argv[1] as string]);
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL);
  }
}

/** 딥링크 URL을 받아 창을 그 경로로 이동시킨다(없으면 생성). */
export function handleDeepLink(rawUrl: string | undefined): void {
  if (!rawUrl) return;
  const route = parseDeepLink(rawUrl);
  if (!route) return;

  let win = getMainWindow();
  if (!win) {
    createMainWindow();
    win = getMainWindow();
  }
  focusMainWindow();
  // SSO/네비 모두 web 상대경로 → APP_URL에 붙여 로드. (web의 기존 SSO 라우트가 처리)
  void win?.loadURL(APP_URL.replace(/\/$/, '') + route.webPath);
  // 이미 로드된 SPA라면 IPC로 클라이언트 라우팅도 시도(중복 무해).
  win?.webContents.send(IPC.deepLink, route.webPath);
}

/** macOS: open-url 이벤트. Windows/Linux: argv(2차 기동). */
export function wireDeepLinkEvents(): void {
  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });
}

/** Windows 2차 기동 argv에서 campfire:// 추출. */
export function extractDeepLinkFromArgv(argv: string[]): string | undefined {
  return argv.find((a) => a.startsWith(`${PROTOCOL}://`));
}
```

- [ ] **Step 2: Wire into `index.ts`**

- Before `app.whenReady()`: call `registerProtocol(); wireDeepLinkEvents();`
- In `second-instance` handler change to: `(_e, argv) => { focusMainWindow(); handleDeepLink(extractDeepLinkFromArgv(argv)); }`
- After `createMainWindow()` in whenReady (Windows cold-start via protocol): `handleDeepLink(extractDeepLinkFromArgv(process.argv));`
- Add imports from `./deeplink`.

- [ ] **Step 3: Build + typecheck + commit**

Run: `pnpm --filter @campfire/desktop build && pnpm --filter @campfire/desktop typecheck` → PASS.
```bash
git add apps/desktop/src/main/deeplink.ts apps/desktop/src/main/index.ts
git commit -m "feat(desktop): campfire:// 프로토콜 등록 + 딥링크 디스패치(SSO 핸드오프)"
```

---

### Task 13: Badge (IPC → dock/taskbar)

**Files:**
- Create: `apps/desktop/src/main/badge.ts`
- Modify: `apps/desktop/src/main/index.ts`

- [ ] **Step 1: Implement `badge.ts`**

```ts
import { app, ipcMain, nativeImage } from 'electron';
import { IPC } from './ipc';
import { getMainWindow } from './window';

export function registerBadge(): void {
  ipcMain.on(IPC.setBadge, (_event, count: number) => {
    const n = typeof count === 'number' && count > 0 ? Math.floor(count) : 0;
    // macOS dock 뱃지 + Linux Unity.
    app.setBadgeCount(n);
    // Windows: 작업표시줄 오버레이 아이콘(숫자 점). count 0이면 제거.
    if (process.platform === 'win32') {
      const win = getMainWindow();
      if (!win) return;
      win.setOverlayIcon(n > 0 ? nativeImage.createEmpty() : null, n > 0 ? `${n} unread` : '');
    }
  });
}
```
*(Windows overlay는 v1에서 단색 점으로 시작; 숫자 렌더 오버레이는 후속.)*

- [ ] **Step 2: Init** — `index.ts` whenReady: `registerBadge();` + import.

- [ ] **Step 3: Build + typecheck + commit**

Run: `pnpm --filter @campfire/desktop build && pnpm --filter @campfire/desktop typecheck` → PASS.
```bash
git add apps/desktop/src/main/badge.ts apps/desktop/src/main/index.ts
git commit -m "feat(desktop): 미읽음 뱃지 IPC(mac dock / win 오버레이)"
```

---

### Task 14: Notification activation → focus + navigate

**Files:**
- Create: `apps/desktop/src/main/notifications.ts`
- Modify: `apps/desktop/src/main/index.ts`

- [ ] **Step 1: Implement `notifications.ts`** (Electron auto-shows web `Notification`; we handle clicks)

```ts
import { ipcMain } from 'electron';
import { IPC } from './ipc';
import { focusMainWindow, getMainWindow } from './window';

/**
 * 웹의 Notification API는 Electron이 네이티브로 자동 표시한다.
 * 클릭 시 web이 preload 브리지로 알린 경로(IPC.focusAndNavigate)를 받아 창을 포커스하고
 * 클라이언트 라우팅 이벤트를 되쏜다.
 */
export function registerNotifications(): void {
  ipcMain.on(IPC.focusAndNavigate, (_event, path: string) => {
    focusMainWindow();
    if (typeof path === 'string' && path.startsWith('/')) {
      getMainWindow()?.webContents.send(IPC.notificationActivated, path);
    }
  });
}
```

- [ ] **Step 2: Extend preload bridge** — add to `apps/desktop/src/preload/bridge.ts` `api`:

```ts
  /** 웹 → 메인: 알림 클릭 시 창 포커스 + 해당 경로 라우팅 요청. */
  focusAndNavigate(path: string): void {
    ipcRenderer.send(IPC.focusAndNavigate, path);
  },
```

- [ ] **Step 3: Init** — `index.ts` whenReady: `registerNotifications();` + import.

- [ ] **Step 4: Build + typecheck + commit**

Run: `pnpm --filter @campfire/desktop build && pnpm --filter @campfire/desktop typecheck` → PASS.
```bash
git add apps/desktop/src/main/notifications.ts apps/desktop/src/preload/bridge.ts apps/desktop/src/main/index.ts
git commit -m "feat(desktop): 네이티브 알림 클릭→창 포커스+채널 네비 브리지"
```

---

### Task 15: Auto-launch toggle

**Files:**
- Create: `apps/desktop/src/main/autolaunch.ts`
- Modify: `apps/desktop/src/main/index.ts`

- [ ] **Step 1: Implement `autolaunch.ts`**

```ts
import { app } from 'electron';

/** 로그인 시 자동 시작(트레이로 조용히). v1 기본 ON, 메뉴/설정 토글은 후속. */
export function enableAutoLaunch(enabled = true): void {
  if (!app.isPackaged) return; // 개발 빌드는 미적용
  app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: true, args: ['--hidden'] });
}
```

- [ ] **Step 2: Init** — `index.ts` whenReady: `enableAutoLaunch(true);` + import. (창 표시는 `--hidden` argv면 `ready-to-show`에서 show 생략 — window.ts에 `if (!process.argv.includes('--hidden')) mainWindow?.show();` 로 변경.)

- [ ] **Step 3: Build + typecheck + commit**

Run: `pnpm --filter @campfire/desktop build && pnpm --filter @campfire/desktop typecheck` → PASS.
```bash
git add apps/desktop/src/main/autolaunch.ts apps/desktop/src/main/index.ts apps/desktop/src/main/window.ts
git commit -m "feat(desktop): 로그인 시 자동 시작(숨김 기동)"
```

---

### Task 16: Web-side desktop bridge (additive, TDD)

**Files:**
- Create: `apps/web/src/lib/desktop-bridge.ts`
- Test: `apps/web/src/lib/desktop-bridge.test.ts`
- Modify (wire): `apps/web/src/components/layout/AppShell.tsx` (call bridge init)

- [ ] **Step 1: Write the failing test `desktop-bridge.test.ts`**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isDesktop, pushBadge } from './desktop-bridge';

describe('desktop-bridge', () => {
  beforeEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });
  it('campfireDesktop 없으면 isDesktop=false', () => {
    (globalThis as { window?: unknown }).window = {};
    expect(isDesktop()).toBe(false);
  });
  it('campfireDesktop 있으면 isDesktop=true', () => {
    (globalThis as { window?: unknown }).window = { campfireDesktop: { isDesktop: true } };
    expect(isDesktop()).toBe(true);
  });
  it('pushBadge는 데스크톱에서만 setBadge 호출', () => {
    const setBadge = vi.fn();
    (globalThis as { window?: unknown }).window = { campfireDesktop: { isDesktop: true, setBadge } };
    pushBadge(3);
    expect(setBadge).toHaveBeenCalledWith(3);
  });
  it('웹(비데스크톱)에서 pushBadge는 무동작(throw 없음)', () => {
    (globalThis as { window?: unknown }).window = {};
    expect(() => pushBadge(3)).not.toThrow();
  });
});
```

- [ ] **Step 2: Run test → FAIL**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/desktop-bridge.test.ts`

- [ ] **Step 3: Implement `desktop-bridge.ts`**

```ts
/**
 * 웹 ↔ 데스크톱 셸 연동(가산). 데스크톱(Electron preload)에서만 window.campfireDesktop 존재.
 * 웹 브라우저에선 전부 no-op이라 단일 코드베이스 유지.
 */
interface DesktopApi {
  isDesktop: boolean;
  appVersion?: string;
  setBadge?: (count: number) => void;
  onDeepLink?: (cb: (path: string) => void) => void;
  onNotificationActivated?: (cb: (path: string) => void) => void;
  focusAndNavigate?: (path: string) => void;
}

function api(): DesktopApi | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { campfireDesktop?: DesktopApi };
  return w.campfireDesktop ?? null;
}

export function isDesktop(): boolean {
  return api()?.isDesktop === true;
}

/** 미읽음 수를 네이티브 뱃지로 전달(웹에선 no-op). */
export function pushBadge(count: number): void {
  api()?.setBadge?.(count);
}

/** 알림 클릭 시 데스크톱에 포커스+네비 요청(웹에선 no-op). */
export function requestFocusNavigate(path: string): void {
  api()?.focusAndNavigate?.(path);
}

/** 딥링크/알림 활성화 → 라우팅 콜백 등록(웹에선 no-op). */
export function onDesktopNavigate(cb: (path: string) => void): void {
  api()?.onDeepLink?.(cb);
  api()?.onNotificationActivated?.(cb);
}
```

- [ ] **Step 4: Run test → PASS**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/desktop-bridge.test.ts` → Expected: PASS (4 tests).

- [ ] **Step 5: Wire into `AppShell.tsx`** — add a `useEffect` that registers `onDesktopNavigate((path) => router.push(path))` and pushes unread count via `pushBadge(unreadCount)` when it changes. Guard all calls behind `isDesktop()` (no-op on web). Keep it additive — do not change existing web behavior.

```tsx
// AppShell.tsx (발췌 — 기존 컴포넌트 안 useEffect 추가)
import { isDesktop, onDesktopNavigate, pushBadge } from '@/lib/desktop-bridge';
// ...
useEffect(() => {
  if (!isDesktop()) return;
  onDesktopNavigate((path) => router.push(path));
}, [router]);
useEffect(() => {
  if (!isDesktop()) return;
  pushBadge(totalUnreadCount); // 기존 미읽음 집계 값 사용
}, [totalUnreadCount]);
```

- [ ] **Step 6: Typecheck web + commit**

Run: `pnpm --filter @campfire/web typecheck` → Expected: PASS.
```bash
git add apps/web/src/lib/desktop-bridge.ts apps/web/src/lib/desktop-bridge.test.ts apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(web): 데스크톱 셸 연동 브리지(isDesktop·뱃지·딥링크/알림 네비, 가산)"
```

---

# PHASE P2 — Signing + Notarization + Auto-Update

> **Gate:** Apple Developer ID cert + notarization API key, and Windows OV cert must be in hand and injected via env/CI secrets (`CSC_LINK`/`CSC_KEY_PASSWORD`, `APPLE_API_KEY`/`APPLE_API_KEY_ID`/`APPLE_API_ISSUER`, `WIN_CSC_LINK`/`WIN_CSC_KEY_PASSWORD`). Local unsigned `--dir` packs work without them for testing.

### Task 17: electron-builder config (mac dmg/zip, win nsis, protocol, Info.plist strings)

**Files:**
- Create: `apps/desktop/electron-builder.yml`

- [ ] **Step 1: Create `electron-builder.yml`**

```yaml
appId: net.likelion.campfire
productName: Campfire
copyright: © likelion
directories:
  output: release
  buildResources: build
files:
  - dist/**
  - build/icon.*
protocols:
  - name: Campfire
    schemes: [campfire]
mac:
  category: public.app-category.education
  target:
    - { target: dmg, arch: [arm64, x64] }
    - { target: zip, arch: [arm64, x64] }   # zip = 자동업데이트 피드용 필수
  hardenedRuntime: true
  gatekeeperAssess: false
  entitlements: build/entitlements.mac.plist
  entitlementsInherit: build/entitlements.mac.plist
  extendInfo:
    NSCameraUsageDescription: Campfire 화상 강의에서 카메라를 사용합니다.
    NSMicrophoneUsageDescription: Campfire 화상 강의에서 마이크를 사용합니다.
win:
  target:
    - { target: nsis, arch: [x64] }
nsis:
  oneClick: false
  perMachine: false
  allowToChangeInstallationDirectory: true
publish:
  provider: generic
  url: https://objectstorage.ap-seoul-1.oraclecloud.com/n/<namespace>/b/campfire-desktop/o   # OCI 버킷 공개 URL prefix
```

- [ ] **Step 2: Local unsigned pack verification**

Run: `pnpm --filter @campfire/desktop pack`
Expected: `apps/desktop/release/` contains an unpacked app; launches and behaves like P1 dev build.

- [ ] **Step 3: Commit**

```bash
git add apps/desktop/electron-builder.yml
git commit -m "build(desktop): electron-builder 설정(mac dmg/zip·win nsis·프로토콜·Info.plist)"
```

---

### Task 18: Notarization + signing scripts (CI-injected creds)

**Files:**
- Modify: `apps/desktop/package.json` (add `afterSign` notarize hook + dep)
- Create: `apps/desktop/notarize.cjs`

- [ ] **Step 1: Add notarize dep** — `pnpm --filter @campfire/desktop add -D @electron/notarize`

- [ ] **Step 2: Create `notarize.cjs`**

```js
const { notarize } = require('@electron/notarize');

exports.default = async function notarizing(context) {
  if (context.electronPlatformName !== 'darwin') return;
  if (!process.env.APPLE_API_KEY) {
    console.log('[notarize] APPLE_API_KEY 미설정 — 공증 건너뜀(로컬/비서명)');
    return;
  }
  const appName = context.packager.appInfo.productFilename;
  await notarize({
    appBundleId: 'net.likelion.campfire',
    appPath: `${context.appOutDir}/${appName}.app`,
    appleApiKey: process.env.APPLE_API_KEY,
    appleApiKeyId: process.env.APPLE_API_KEY_ID,
    appleApiIssuer: process.env.APPLE_API_ISSUER,
  });
};
```

- [ ] **Step 3: Wire `afterSign`** — add to `electron-builder.yml`: `afterSign: notarize.cjs`

- [ ] **Step 4: Commit** (signed build verified in CI Task 20 once certs exist)

```bash
git add apps/desktop/notarize.cjs apps/desktop/package.json apps/desktop/electron-builder.yml apps/desktop/pnpm-lock.yaml
git commit -m "build(desktop): macOS 공증(notarytool) afterSign 훅"
```

---

### Task 19: Auto-update wiring + UX

**Files:**
- Create: `apps/desktop/src/main/updater.ts`
- Modify: `apps/desktop/src/main/index.ts`

- [ ] **Step 1: Implement `updater.ts`**

```ts
import { autoUpdater } from 'electron-updater';
import { app } from 'electron';

const SIX_HOURS = 6 * 60 * 60 * 1000;

/** 자동업데이트: 기동 시 + 6시간마다 확인, 백그라운드 다운로드, 종료 시 설치. */
export function initAutoUpdater(): void {
  if (!app.isPackaged) return; // 개발 빌드 제외
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('error', (err) => console.error('[updater]', err?.message ?? err));

  const check = (): void => {
    autoUpdater.checkForUpdates().catch((e) => console.error('[updater] check 실패', e));
  };
  check();
  setInterval(check, SIX_HOURS);
}
```

- [ ] **Step 2: Init** — `index.ts` whenReady: `initAutoUpdater();` + import.

- [ ] **Step 3: Build + typecheck + commit**

Run: `pnpm --filter @campfire/desktop build && pnpm --filter @campfire/desktop typecheck` → PASS.
```bash
git add apps/desktop/src/main/updater.ts apps/desktop/src/main/index.ts
git commit -m "feat(desktop): electron-updater 자동업데이트(OCI generic 피드)"
```

---

# PHASE P3 — CI / Release + Polish

### Task 20: GitHub Actions build matrix (sign + notarize + publish)

**Files:**
- Create: `.github/workflows/desktop-release.yml`

- [ ] **Step 1: Create workflow**

```yaml
name: desktop-release
on:
  push:
    tags: ['desktop-v*']
jobs:
  build:
    strategy:
      matrix:
        include:
          - { os: macos-14, platform: mac }
          - { os: windows-2022, platform: win }
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm --filter @campfire/desktop build
      - name: Build + publish (mac)
        if: matrix.platform == 'mac'
        run: pnpm --filter @campfire/desktop dist --publish always
        env:
          CSC_LINK: ${{ secrets.MAC_CSC_LINK }}
          CSC_KEY_PASSWORD: ${{ secrets.MAC_CSC_KEY_PASSWORD }}
          APPLE_API_KEY: ${{ secrets.APPLE_API_KEY }}
          APPLE_API_KEY_ID: ${{ secrets.APPLE_API_KEY_ID }}
          APPLE_API_ISSUER: ${{ secrets.APPLE_API_ISSUER }}
          OCI_PUBLISH_URL: ${{ secrets.OCI_PUBLISH_URL }}
      - name: Build + publish (win)
        if: matrix.platform == 'win'
        run: pnpm --filter @campfire/desktop dist --publish always
        env:
          CSC_LINK: ${{ secrets.WIN_CSC_LINK }}
          CSC_KEY_PASSWORD: ${{ secrets.WIN_CSC_KEY_PASSWORD }}
          OCI_PUBLISH_URL: ${{ secrets.OCI_PUBLISH_URL }}
```
*(electron-builder `generic` publish는 S3 호환 업로드가 아니므로, OCI 업로드는 `--publish never` + 별도 `oci os object put` 스텝으로 교체 가능. 토큰/엔드포인트 확정 시 결정 — 둘 중 동작하는 쪽으로.)*

- [ ] **Step 2: Commit**

```bash
git add .github/workflows/desktop-release.yml
git commit -m "ci(desktop): mac+win 빌드·서명·공증·퍼블리시 매트릭스"
```

---

### Task 21: Offline/error fallback page

**Files:**
- Create: `apps/desktop/src/renderer/error.html`
- Modify: `apps/desktop/src/main/window.ts` (load error page on `did-fail-load`)
- Modify: `apps/desktop/build.mjs` (copy renderer/ to dist/)

- [ ] **Step 1: Create `error.html`** (minimal, dark, retry button)

```html
<!doctype html><html lang="ko"><head><meta charset="utf-8">
<style>body{background:#1e1f22;color:#ddd;font-family:system-ui;display:flex;
height:100vh;margin:0;align-items:center;justify-content:center;flex-direction:column;gap:16px}
button{background:#f97316;border:0;color:#fff;padding:10px 20px;border-radius:8px;cursor:pointer}</style>
</head><body>
<h2>🔥 Campfire에 연결할 수 없습니다</h2>
<p>네트워크를 확인한 뒤 다시 시도해 주세요.</p>
<button onclick="location.href='RETRY_URL'">다시 시도</button>
</body></html>
```

- [ ] **Step 2: Copy renderer in `build.mjs`** — append:
```js
import { cpSync } from 'node:fs';
cpSync('src/renderer', 'dist/renderer', { recursive: true });
```

- [ ] **Step 3: Load error page on failure** — in `window.ts`, after creating window:
```ts
  mainWindow.webContents.on('did-fail-load', (_e, code, _desc, validatedURL) => {
    if (code === -3) return; // aborted (정상 네비)
    if (validatedURL.startsWith(APP_URL)) {
      const errorPage = path.join(__dirname, 'renderer', 'error.html');
      void mainWindow?.loadFile(errorPage, { query: { retry: APP_URL } });
    }
  });
```
*(error.html의 `RETRY_URL`은 `did-finish-load`에서 query의 retry로 치환하거나, 간단히 `location.reload()`로 대체.)*

- [ ] **Step 4: Build + MANUAL VERIFY (네트워크 끊고 기동 → 에러 페이지) + commit**

```bash
git add apps/desktop/src/renderer/error.html apps/desktop/src/main/window.ts apps/desktop/build.mjs
git commit -m "feat(desktop): 오프라인/연결실패 폴백 페이지 + 재시도"
```

---

### Task 22: Final cross-platform QA + docs

**Files:**
- Create: `apps/desktop/README.md` (dev/build/release runbook)

- [ ] **Step 1: Write `apps/desktop/README.md`** — dev 실행, 빌드, 인증서 env 주입, 릴리스 태깅(`desktop-v*`), 업데이트 피드 위치, macOS 화면녹화 권한 안내.

- [ ] **Step 2: MANUAL QA MATRIX (macOS + Windows)** — 각 항목 체크:
  - [ ] 로그인 지속(재시작 후 유지)
  - [ ] SSO 딥링크(`campfire://sso/likelion?t=`) → 세션 발급
  - [ ] 카메라 표시
  - [ ] 화면공유(시스템 피커/폴백)
  - [ ] 네이티브 알림 + 클릭 → 창 포커스 + 채널 이동
  - [ ] 미읽음 뱃지(dock/taskbar)
  - [ ] 트레이 최소화/복원/종료
  - [ ] 자동시작(로그인 시 숨김 기동)
  - [ ] 오프라인 폴백 페이지
  - [ ] 자동업데이트(스테이징 태그 → 구버전이 신버전 받음)

- [ ] **Step 3: Commit**

```bash
git add apps/desktop/README.md
git commit -m "docs(desktop): dev/build/release 런북 + QA 매트릭스"
```

---

## Notes for the Implementer

- **TDD scope:** Pure logic (`url-allow`, `deeplink-parse`, web `desktop-bridge`) is unit-tested. Native/GUI behavior (window, tray, permissions, screen share, badge, updater) is inherently manual — each such task ends with an explicit MANUAL VERIFY step. Do not skip them.
- **commitlint:** subject must NOT start with an uppercase Latin letter. Use Korean or a lowercase word after the type (e.g. `feat(desktop): 메인 창…`).
- **Security invariants (never weaken):** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, origin allowlist on navigation/window-open. The preload exposes only the documented `campfireDesktop` API — no `ipcRenderer` passthrough.
- **macOS screen share:** if `useSystemPicker` is unavailable on the target OS, build the custom renderer picker (list `desktopCapturer.getSources()` thumbnails, post selection back). This is the one item that may expand P0.
- **OCI publish:** verify whether electron-builder `generic` provider can publish to your OCI bucket, or whether a separate `oci os object put` upload step is needed (Task 20 note). Decide once the bucket + credentials exist.
- **Certs gate P2/P3 only.** P0+P1 produce a fully functional unsigned local app for dogfooding.
