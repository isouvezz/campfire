# 데스크톱 화면공유 소스 피커 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Windows/Linux 데스크톱 앱에서 화면공유 시 전체화면/창을 고르는 커스텀 모달 피커(+Windows 시스템 오디오 옵션)를 띄운다.

**Architecture:** 메인 프로세스 `setDisplayMediaRequestHandler`가 `desktopCapturer` 소스를 모아 별도 모달 `BrowserWindow`(로컬 `picker.html`)에 IPC로 전달하고, 사용자가 고른 소스를 `callback`에 넘긴다. macOS는 `useSystemPicker`(네이티브) 유지. 웹앱 무변경.

**Tech Stack:** Electron 33 (main/preload/renderer), esbuild 빌드, vitest(node), 바닐라 JS 렌더러.

---

## 빌드/패턴 사실 (구현 시 전제)

- 빌드: `apps/desktop/build.mjs`가 esbuild로 `src/main/index.ts`→`dist/main.js`, `src/preload/bridge.ts`→`dist/preload.js`를 번들하고 `src/renderer/*`를 `dist/renderer/`로 복사한다.
- 순수 로직은 electron을 import하지 않는 별도 파일로 분리해야 vitest(node)에서 테스트 가능하다(기존 `src/main/deeplink-parse.ts`/`url-allow.ts` 패턴). electron을 import하는 모듈은 node 테스트에서 로드 불가.
- IPC 상수는 `src/main/ipc.ts`의 `IPC` 객체. preload는 `contextBridge.exposeInMainWorld`로 API 노출(`src/preload/bridge.ts` 참고).
- `getMainWindow()`는 `src/main/window.ts`에서 export됨.
- 테스트: vitest `globals:true`, node 환경, 파일 colocate(`*.test.ts`).

## File Structure

- **Create** `src/main/screen-share-audio.ts` — 순수 함수 `screenShareAudio(withAudio, platform)`. electron 미import. 테스트 대상.
- **Create** `src/main/screen-share-audio.test.ts` — 단위테스트.
- **Modify** `src/main/ipc.ts` — `pickerSources`/`pickerChoose` IPC 키 추가.
- **Create** `src/preload/picker.ts` — 모달 전용 preload(`campfirePicker` API + 타입).
- **Create** `src/renderer/picker.html` — 모달 UI(바닐라 JS, 다크테마).
- **Create** `src/main/screen-picker.ts` — `openScreenPicker(parent, sources, opts)` 모달 윈도우 + IPC 오케스트레이션.
- **Modify** `src/main/screenshare.ts` — 핸들러에서 피커 호출 + `screenShareAudio` 사용.
- **Modify** `build.mjs` — picker preload esbuild 엔트리 추가.

---

## Task 1: 순수 함수 `screenShareAudio` + 테스트

**Files:**
- Create: `apps/desktop/src/main/screen-share-audio.ts`
- Test: `apps/desktop/src/main/screen-share-audio.test.ts`

- [ ] **Step 1: 실패하는 테스트 작성**

`apps/desktop/src/main/screen-share-audio.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { screenShareAudio } from './screen-share-audio';

describe('screenShareAudio', () => {
  it('Windows + 체크 → loopback', () => {
    expect(screenShareAudio(true, 'win32')).toBe('loopback');
  });
  it('Windows + 미체크 → undefined', () => {
    expect(screenShareAudio(false, 'win32')).toBeUndefined();
  });
  it('macOS는 체크해도 undefined(네이티브 경로 사용·loopback 미지원)', () => {
    expect(screenShareAudio(true, 'darwin')).toBeUndefined();
  });
  it('Linux는 체크해도 undefined(loopback 미지원)', () => {
    expect(screenShareAudio(true, 'linux')).toBeUndefined();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/desktop exec vitest run src/main/screen-share-audio.test.ts`
Expected: FAIL — `Cannot find module './screen-share-audio'`.

- [ ] **Step 3: 구현**

`apps/desktop/src/main/screen-share-audio.ts`:
```ts
/**
 * 화면공유 시스템 오디오(loopback) 캡처 제약 결정.
 * Electron setDisplayMediaRequestHandler 콜백의 audio 필드 'loopback'은 Windows에서만 지원된다.
 * macOS/Linux는 이 방식의 시스템 오디오 캡처를 지원하지 않으므로 undefined(오디오 없음).
 */
export function screenShareAudio(
  withAudio: boolean,
  platform: NodeJS.Platform,
): 'loopback' | undefined {
  return withAudio && platform === 'win32' ? 'loopback' : undefined;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/desktop exec vitest run src/main/screen-share-audio.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: 커밋**
```bash
git add apps/desktop/src/main/screen-share-audio.ts apps/desktop/src/main/screen-share-audio.test.ts
env -u NODE_OPTIONS git commit -m "feat(desktop): 화면공유 loopback 오디오 제약 순수함수 + 테스트" \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 2: IPC 상수 + 모달 preload + 빌드 엔트리

**Files:**
- Modify: `apps/desktop/src/main/ipc.ts`
- Create: `apps/desktop/src/preload/picker.ts`
- Modify: `apps/desktop/build.mjs`

- [ ] **Step 1: IPC 상수 추가**

`apps/desktop/src/main/ipc.ts` — `IPC` 객체에 두 키 추가(`setCallActive` 줄 다음):
```ts
  setCallActive: 'campfire:set-call-active',
  // 화면공유 소스 피커 모달 ↔ 메인
  pickerSources: 'campfire:picker-sources',
  pickerChoose: 'campfire:picker-choose',
} as const;
```

- [ ] **Step 2: 모달 preload 작성**

`apps/desktop/src/preload/picker.ts`:
```ts
import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../main/ipc';

export interface PickerSource {
  id: string;
  name: string;
  type: 'screen' | 'window';
  thumbnail: string; // dataURL
}
export interface PickerPayload {
  sources: PickerSource[];
  allowAudio: boolean;
}

const api = {
  /** 메인 → 모달: 소스 목록 + 오디오 허용 여부. */
  onSources(cb: (payload: PickerPayload) => void): void {
    ipcRenderer.on(IPC.pickerSources, (_e, payload: PickerPayload) => cb(payload));
  },
  /** 모달 → 메인: 선택한 소스. */
  choose(sourceId: string, withAudio: boolean): void {
    ipcRenderer.send(IPC.pickerChoose, { sourceId, withAudio });
  },
  /** 모달 → 메인: 취소. */
  cancel(): void {
    ipcRenderer.send(IPC.pickerChoose, null);
  },
};

contextBridge.exposeInMainWorld('campfirePicker', api);
export type CampfirePickerApi = typeof api;
```

- [ ] **Step 3: 빌드 엔트리 추가**

`apps/desktop/build.mjs` — bridge preload build 다음, `cpSync` 전에 추가:
```js
// 화면공유 피커 모달 preload
await build({
  ...common,
  entryPoints: ['src/preload/picker.ts'],
  outfile: 'dist/picker-preload.js',
  external: ['electron'],
});
```

- [ ] **Step 4: 타입체크 + 빌드 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/desktop typecheck`
Expected: PASS.
Run: `env -u NODE_OPTIONS pnpm --filter @campfire/desktop build`
Expected: 성공 — `dist/picker-preload.js` 생성됨.

- [ ] **Step 5: 커밋**
```bash
git add apps/desktop/src/main/ipc.ts apps/desktop/src/preload/picker.ts apps/desktop/build.mjs
env -u NODE_OPTIONS git commit -m "feat(desktop): 화면공유 피커 IPC 상수·모달 preload·빌드 엔트리" \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 3: 피커 모달 UI (`picker.html`)

**Files:**
- Create: `apps/desktop/src/renderer/picker.html`

- [ ] **Step 1: HTML 작성**

`apps/desktop/src/renderer/picker.html` — 바닐라 JS. `window.campfirePicker`(preload) 사용. 다크테마. screen/window 섹션 그리드 + (allowAudio 시) 오디오 체크박스 + 취소 버튼. Esc=취소.
```html
<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <title>화면 공유</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; height: 100%; }
    body {
      background: #1e1f22; color: #e6e7e9;
      font: 13px/1.4 -apple-system, "Segoe UI", system-ui, sans-serif;
      display: flex; flex-direction: column;
    }
    header { padding: 14px 18px; font-size: 15px; font-weight: 600; flex: 0 0 auto; }
    main { flex: 1 1 auto; overflow-y: auto; padding: 0 18px 8px; }
    .section-title { margin: 10px 2px 8px; font-size: 11px; letter-spacing: .04em; text-transform: uppercase; color: #9aa0a6; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .card {
      background: #2b2d31; border: 2px solid transparent; border-radius: 8px;
      overflow: hidden; cursor: pointer; text-align: left; padding: 0; color: inherit;
      display: flex; flex-direction: column;
    }
    .card:hover, .card:focus-visible { border-color: #5865f2; outline: none; }
    .card img { width: 100%; aspect-ratio: 16/9; object-fit: cover; background: #000; display: block; }
    .card .name { padding: 6px 8px; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .empty { color: #9aa0a6; padding: 12px 2px; }
    footer { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; padding: 12px 18px; border-top: 1px solid #34363b; }
    .audio { display: flex; align-items: center; gap: 8px; color: #cdd0d4; }
    .audio.hidden { display: none; }
    button.cancel { background: #4e5058; color: #fff; border: none; border-radius: 6px; padding: 8px 16px; cursor: pointer; font-size: 13px; }
    button.cancel:hover { background: #5d5f66; }
  </style>
</head>
<body>
  <header>공유할 화면 선택</header>
  <main>
    <div class="section-title">전체 화면</div>
    <div class="grid" id="screens"></div>
    <div class="section-title">창</div>
    <div class="grid" id="windows"></div>
  </main>
  <footer>
    <label class="audio hidden" id="audioWrap">
      <input type="checkbox" id="audioChk" /> 시스템 소리 공유
    </label>
    <button class="cancel" id="cancelBtn">취소</button>
  </footer>
  <script>
    const screensEl = document.getElementById('screens');
    const windowsEl = document.getElementById('windows');
    const audioWrap = document.getElementById('audioWrap');
    const audioChk = document.getElementById('audioChk');

    function renderGrid(el, items) {
      el.innerHTML = '';
      if (items.length === 0) {
        const d = document.createElement('div');
        d.className = 'empty';
        d.textContent = '없음';
        el.appendChild(d);
        return;
      }
      for (const s of items) {
        const btn = document.createElement('button');
        btn.className = 'card';
        btn.type = 'button';
        const img = document.createElement('img');
        img.src = s.thumbnail;
        img.alt = '';
        const name = document.createElement('div');
        name.className = 'name';
        name.textContent = s.name;
        name.title = s.name;
        btn.appendChild(img);
        btn.appendChild(name);
        btn.addEventListener('click', () => {
          window.campfirePicker.choose(s.id, audioChk.checked);
        });
        el.appendChild(btn);
      }
    }

    window.campfirePicker.onSources((payload) => {
      renderGrid(screensEl, payload.sources.filter((s) => s.type === 'screen'));
      renderGrid(windowsEl, payload.sources.filter((s) => s.type === 'window'));
      audioWrap.classList.toggle('hidden', !payload.allowAudio);
    });

    document.getElementById('cancelBtn').addEventListener('click', () => window.campfirePicker.cancel());
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.campfirePicker.cancel(); });
  </script>
</body>
</html>
```

- [ ] **Step 2: 빌드 확인(렌더러 복사)**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/desktop build`
Expected: 성공 — `dist/renderer/picker.html` 존재.
Run: `test -f apps/desktop/dist/renderer/picker.html && echo OK`
Expected: `OK`.

- [ ] **Step 3: 커밋**
```bash
git add apps/desktop/src/renderer/picker.html
env -u NODE_OPTIONS git commit -m "feat(desktop): 화면공유 소스 피커 모달 UI" \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 4: 모달 윈도우 오케스트레이션 (`screen-picker.ts`)

**Files:**
- Create: `apps/desktop/src/main/screen-picker.ts`

- [ ] **Step 1: 구현**

`apps/desktop/src/main/screen-picker.ts`:
```ts
import { BrowserWindow, ipcMain, type IpcMainEvent, type DesktopCapturerSource } from 'electron';
import path from 'node:path';
import { IPC } from './ipc';

export interface PickerChoice {
  sourceId: string;
  withAudio: boolean;
}

/**
 * 화면공유 소스 선택 모달을 띄우고 사용자의 선택을 기다린다.
 * 선택 시 { sourceId, withAudio }, 취소/창닫힘 시 null. 콜백 무한대기 방지를 위해 항상 resolve된다.
 */
export function openScreenPicker(
  parent: BrowserWindow | null,
  sources: DesktopCapturerSource[],
  opts: { allowAudio: boolean },
): Promise<PickerChoice | null> {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      parent: parent ?? undefined,
      modal: parent != null,
      width: 760,
      height: 560,
      resizable: false,
      minimizable: false,
      maximizable: false,
      frame: false,
      backgroundColor: '#1e1f22',
      show: false,
      title: '화면 공유',
      webPreferences: {
        preload: path.join(__dirname, 'picker-preload.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });

    let settled = false;
    function finish(value: PickerChoice | null): void {
      if (settled) return;
      settled = true;
      ipcMain.removeListener(IPC.pickerChoose, onChoose);
      if (!win.isDestroyed()) win.close();
      resolve(value);
    }
    function onChoose(event: IpcMainEvent, payload: PickerChoice | null): void {
      if (event.sender !== win.webContents) return; // 이 모달의 메시지만 수락
      finish(payload);
    }

    ipcMain.on(IPC.pickerChoose, onChoose);
    win.on('closed', () => finish(null));
    win.once('ready-to-show', () => win.show());

    void win
      .loadFile(path.join(__dirname, 'renderer', 'picker.html'))
      .then(() => {
        win.webContents.send(IPC.pickerSources, {
          allowAudio: opts.allowAudio,
          sources: sources.map((s) => ({
            id: s.id,
            name: s.name,
            type: s.id.startsWith('screen:') ? 'screen' : 'window',
            thumbnail: s.thumbnail.toDataURL(),
          })),
        });
      })
      .catch(() => finish(null));
  });
}
```

- [ ] **Step 2: 타입체크 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/desktop typecheck`
Expected: PASS. (electron 타입에서 `IpcMainEvent`, `DesktopCapturerSource` 정상 import 확인.)

- [ ] **Step 3: 커밋**
```bash
git add apps/desktop/src/main/screen-picker.ts
env -u NODE_OPTIONS git commit -m "feat(desktop): 화면공유 소스 피커 모달 윈도우 오케스트레이션" \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 5: 핸들러 재작성 (`screenshare.ts`)

**Files:**
- Modify: `apps/desktop/src/main/screenshare.ts`

- [ ] **Step 1: 전체 재작성**

`apps/desktop/src/main/screenshare.ts` 전체를 아래로 교체:
```ts
import { session, desktopCapturer, type Session } from 'electron';
import { getMainWindow } from './window';
import { openScreenPicker } from './screen-picker';
import { screenShareAudio } from './screen-share-audio';

// 동시 화면공유 요청에 모달이 중첩 생성되는 것을 막는 가드.
let pickerOpen = false;

/**
 * getDisplayMedia 처리.
 * - macOS 15+: useSystemPicker가 OS 네이티브 피커로 처리(이 핸들러는 호출되지 않음).
 * - Windows/Linux(및 구 macOS 폴백): desktopCapturer 소스를 커스텀 모달 피커로 선택.
 *   Windows에서 "시스템 소리 공유" 선택 시 loopback 오디오 동반.
 */
export function configureScreenShare(): void {
  const ses: Session = session.fromPartition('persist:campfire');

  ses.setDisplayMediaRequestHandler(
    (_request, callback) => {
      if (pickerOpen) {
        callback({});
        return;
      }
      pickerOpen = true;
      desktopCapturer
        .getSources({
          types: ['screen', 'window'],
          thumbnailSize: { width: 320, height: 180 },
        })
        .then(async (sources) => {
          const choice = await openScreenPicker(getMainWindow(), sources, {
            allowAudio: process.platform === 'win32',
          });
          if (!choice) {
            callback({});
            return;
          }
          const source = sources.find((s) => s.id === choice.sourceId);
          if (!source) {
            callback({});
            return;
          }
          callback({ video: source, audio: screenShareAudio(choice.withAudio, process.platform) });
        })
        .catch((err) => {
          console.error('[screenshare] 소스 수집/피커 실패', err);
          callback({});
        })
        .finally(() => {
          pickerOpen = false;
        });
    },
    // macOS는 가능하면 OS 네이티브 피커 사용. Windows/Linux는 위 커스텀 핸들러로 폴백.
    { useSystemPicker: true },
  );
}
```

- [ ] **Step 2: 타입체크 + 빌드 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/desktop typecheck`
Expected: PASS. (`callback({ video, audio })`의 audio 타입이 `'loopback' | undefined`와 호환됨.)
Run: `env -u NODE_OPTIONS pnpm --filter @campfire/desktop build`
Expected: 성공.

- [ ] **Step 3: 전체 단위테스트 확인(회귀 없음)**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/desktop test`
Expected: PASS — 기존 테스트 + `screen-share-audio` 테스트.

- [ ] **Step 4: 커밋**
```bash
git add apps/desktop/src/main/screenshare.ts
env -u NODE_OPTIONS git commit -m "fix(desktop): 화면공유 시 커스텀 소스 피커 노출(Windows/Linux)" \
  -m "기존엔 첫 화면을 자동 선택해 창/다른 디스플레이를 못 골랐음. desktopCapturer 소스를" \
  -m "모달 피커로 선택하게 하고, Windows는 시스템 소리(loopback) 옵션 제공. macOS 네이티브 유지." \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 6: 최종 검증 + 수동 QA 안내

**Files:** (없음 — 검증만)

- [ ] **Step 1: 전체 typecheck/lint/build/test**

Run(차례로, 모두 통과 기대):
- `env -u NODE_OPTIONS pnpm --filter @campfire/desktop typecheck`
- `env -u NODE_OPTIONS pnpm --filter @campfire/desktop test`
- `env -u NODE_OPTIONS pnpm --filter @campfire/desktop build`

`dist/`에 `main.js`, `preload.js`, `picker-preload.js`, `renderer/picker.html` 존재 확인.

- [ ] **Step 2: 수동 QA 항목(Windows 빌드 — 사람이 확인)**

자동화 불가(Electron 렌더러). 다음을 점검 항목으로 보고:
1. 화면공유 시작 → 모달 피커 노출(전체 화면/창 썸네일 그리드).
2. 특정 디스플레이 선택 → 그 화면이 공유됨. 멀티모니터에서 각각 선택 가능.
3. 특정 창 선택 → 그 창이 공유됨.
4. "시스템 소리 공유" 체크 → 시스템 오디오 동반(Windows). 미체크 시 영상만.
5. 취소/Esc → 공유 미시작(에러 토스트 없이 조용히).
6. macOS 빌드: 기존 네이티브 피커 그대로(커스텀 모달 미노출) — 회귀 없음.

- [ ] **Step 3: 릴리스 메모**

데스크톱 앱 변경이라 **서명된 Windows 빌드 재배포** 필요. Windows 코드서명 방식(서명/미서명+경고)은 별도 결정 사항(메모상 보류) — PR 설명에 명시.

---

## Self-Review (작성자 점검 결과)

**1. 스펙 커버리지:**
- Windows/Linux 커스텀 피커 → Task 5 핸들러 + Task 4 모달. ✅
- macOS 네이티브 유지 → Task 5 `{ useSystemPicker: true }` 유지. ✅
- 전체화면+창 → Task 4 `types:['screen','window']`, Task 3 두 섹션. ✅
- 오디오(Windows 전용) → Task 1 `screenShareAudio` + Task 3 체크박스(allowAudio) + Task 5 `allowAudio: win32`. ✅
- 웹앱 무변경 → desktop 파일만 수정. ✅
- 취소/실패 시 callback({}) → Task 4 finish(null)+Task 5 분기. ✅
- 모달 다중오픈 방지 → Task 5 `pickerOpen` 가드. ✅
- 빌드 통합 → Task 2 build.mjs 엔트리, renderer cpSync. ✅

**2. 플레이스홀더 스캔:** 모든 코드 스텝에 실제 코드 포함. 모호 지시 없음. ✅

**3. 타입 일관성:** `PickerChoice {sourceId, withAudio}`(preload·screen-picker 동일), `PickerPayload {sources, allowAudio}`, IPC 키 `pickerSources`/`pickerChoose` 일관. `screenShareAudio(withAudio, platform)` 시그니처 Task1 정의=Task5 사용 일치. `campfirePicker.choose(sourceId, withAudio)`/`cancel()`=picker.html 호출과 일치. ✅

**4. 비범위(YAGNI):** macOS 커스텀·탭 공유·썸네일 갱신·Linux 오디오·해상도 옵션 제외. ✅
