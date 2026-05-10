# Desktop App (Electron) — Design

**Date**: 2026-05-10
**Author**: 재헌 + Claude (brainstorming)
**Status**: Draft (awaiting user spec review)

## §0 Goal

캠프파이어 학생/강사용 데스크톱 앱을 추가해, 사용자가 브라우저 외에 별도 앱으로 채팅·비디오 학습 환경에 상시 접속할 수 있게 한다. 운영 web 코드를 약 95% 재활용 (hosted mode)하고, OS-level 통합 (네이티브 알림, 딥링크, badge)로 데스크톱다운 경험을 제공.

## §1 한 줄 요약

캠프파이어 학생/강사용 데스크톱 앱(`apps/desktop`) — Electron이 운영 도메인을 hosted 모드로 로드하여 약 95% 코드 재활용. macOS Universal + Windows x64. OS 알림 / 딥링크 / badge 통합. Cloudflare R2 + electron-updater silent auto-update.

## §2 Brainstorming Decisions

| # | 결정 | 선택 |
|---|------|------|
| Q1 | 사용자 범위 | 학생/강사 (apps/web 전용). admin은 브라우저 사용 |
| Q2 | feature 범위 | Tier 2 — OS 알림 + 딥링크 + badge |
| Q3 | 인증 | Cookie 공유 (NextAuth 기존 흐름) |
| Q4 | 배포 채널 | Cloudflare R2 |
| Q5 | 코드 서명 | Phase 1 unsigned (MVP), Phase 2 macOS Developer ID 검토 |
| Q6-1 | 빌드 타겟 | macOS Universal (Intel + Apple Silicon) + Windows x64 |
| Q6-2 | 닫기 동작 | 종료 (트레이 minimize 안 함) |
| Q6-3 | 자동 업데이트 UX | Silent (백그라운드 다운로드, 다음 실행 시 적용) |

## §3 Architecture

### 3.1 High-level

```
┌─────────────────────────────────────────────────────────┐
│  Electron 앱 (apps/desktop)                             │
│  ┌───────────────────────────────────────────────────┐  │
│  │ Main Process (electron/main.ts)                   │  │
│  │ - BrowserWindow 생성·관리                          │  │
│  │ - IPC handler (renderer↔main)                     │  │
│  │ - 자동 업데이트 (electron-updater)                 │  │
│  │ - 딥링크 (campfire:// scheme)                      │  │
│  │ - Native 알림 (new Notification)                  │  │
│  │ - Badge count (app.setBadgeCount)                 │  │
│  └───────────────────────────────────────────────────┘  │
│              │                          │                │
│              ▼                          ▼                │
│  ┌───────────────────────────────────────────────────┐  │
│  │ Preload (electron/preload.ts)                     │  │
│  │ - contextBridge로 안전한 IPC API 노출              │  │
│  │ - window.campfireDesktop = { notify, ... }        │  │
│  └───────────────────────────────────────────────────┘  │
│              │                                           │
│              ▼                                           │
│  ┌───────────────────────────────────────────────────┐  │
│  │ Renderer (BrowserWindow.loadURL(APP_URL))         │  │
│  │ - 운영 도메인 로드                                 │  │
│  │ - 운영 web 그대로 (Next.js, Socket.io, LiveKit)   │  │
│  │ - 데스크톱 감지 시 window.campfireDesktop 사용    │  │
│  └───────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────┘
              │ HTTPS
              ▼
   운영 캠프파이어 (https://<domain>)
```

### 3.2 Hosted Mode 선택 이유

번들 모드 (Next.js 정적 빌드 패키징) 는 캠프파이어에 부적합:
- 서버 컴포넌트 / API routes / SSR 못 씀
- Socket.io / LiveKit 모두 서버 필요 → 어차피 네트워크 필수
- 오프라인 사용 시나리오 0 (채팅/영상 핵심 기능)

결과: web의 모든 변경이 desktop에 자동 반영. PR 머지 = desktop도 즉시 새 버전.

### 3.3 Electron 선택 이유 (vs Tauri)

LiveKit 비디오 + Socket.io 실시간 안정성은 Chromium 보장이 필수. Tauri는 macOS에서 시스템 WKWebView를 쓰므로 WebRTC가 불안정. Electron은 Chromium 번들 → 브라우저와 동일한 동작 보장. 번들 사이즈 ~150MB는 내부 교육툴이라 부담 적음.

## §4 Project Structure

```
apps/desktop/                     ← 신규
  electron/
    main.ts                       # 메인 프로세스 entry
    preload.ts                    # contextBridge IPC
    auto-updater.ts               # electron-updater 설정
    deep-link.ts                  # campfire:// 핸들러
    notification.ts               # OS 알림 wrapper
    badge.ts                      # macOS dock / Windows taskbar badge
    window.ts                     # BrowserWindow 생성 helper
    ipc.ts                        # IPC 채널 정의 (타입 공유)
  src/
    bridge.ts                     # renderer-side helper (web에서 import)
  package.json
  electron-builder.yml            # 빌드 + R2 publish 설정
  tsconfig.json
  assets/
    icon.icns                     # macOS
    icon.ico                      # Windows
    icon.png                      # 백업 (PNG 1024x1024)

apps/web/src/
  hooks/use-desktop-bridge.ts     # web 측 desktop API 사용 (조건부)
```

기존 monorepo 패턴 따름:
- `packages/shared` 의 타입을 `apps/desktop`도 import 가능
- `pnpm --filter @campfire/desktop ...` 으로 task 실행
- `turbo.json` 에 `dev` / `build` task 등록

## §5 IPC Boundary (Safety Model)

main process를 직접 노출하지 않고 `contextBridge`로 명시적 API만 renderer에 제공.

### 5.1 Preload-exposed API

```typescript
// electron/preload.ts
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('campfireDesktop', {
  isDesktop: true,
  version: () => ipcRenderer.invoke('app:version'),
  showNotification: (title: string, body: string, payload?: NotifyPayload) =>
    ipcRenderer.invoke('notify:show', { title, body, payload }),
  setBadgeCount: (count: number) => ipcRenderer.invoke('badge:set', count),
  onDeepLink: (handler: (url: string) => void) =>
    ipcRenderer.on('deep-link', (_, url) => handler(url)),
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  onWindowFocus: (handler: (focused: boolean) => void) =>
    ipcRenderer.on('window:focus', (_, focused) => handler(focused)),
});
```

### 5.2 Web-side Bridge

`apps/web/src/hooks/use-desktop-bridge.ts`:
```typescript
type CampfireDesktopAPI = {
  isDesktop: true;
  version(): Promise<string>;
  showNotification(title: string, body: string, payload?: NotifyPayload): Promise<void>;
  setBadgeCount(n: number): Promise<void>;
  onDeepLink(handler: (url: string) => void): void;
  openExternal(url: string): Promise<void>;
  onWindowFocus(handler: (focused: boolean) => void): void;
};

declare global {
  interface Window { campfireDesktop?: CampfireDesktopAPI }
}

export function useDesktopBridge() {
  const isDesktop = typeof window !== 'undefined' && !!window.campfireDesktop;
  // web 환경에서는 no-op fallback 제공
  return { isDesktop, ...wrappers };
}
```

### 5.3 Security Defaults

BrowserWindow 옵션:
- `nodeIntegration: false`
- `contextIsolation: true`
- `webSecurity: true` (운영 cert 정상 도달 후)
- `sandbox: true` (renderer)

이로써 운영 web에서 임의 JS가 main process에 접근할 수 없고, exposed API만 호출 가능.

## §6 Auth Flow (Cookie Sharing)

1. **첫 실행**: BrowserWindow가 `https://<domain>/login` 로드 → 사용자 로그인 → NextAuth가 `__Secure-authjs.session-token` cookie 발급
2. Electron `session.defaultSession`이 cookie 자동 영속화 (OS userData dir)
3. **다음 실행**: cookie 유효 시 → `https://<domain>/` 로드 → middleware가 통과 → 자동 진입
4. **Cookie 만료 시**: NextAuth가 `/login`으로 리다이렉트 → 사용자가 데스크톱 앱 안에서 재로그인

→ NextAuth / web 코드 변경 0. Cookie 공유는 Electron 기본 동작.

## §7 Native Integration (Tier 2)

### 7.1 OS Notifications

```
운영 web (Socket.io 이벤트 수신)
   └─ message:new / dm:new / mention 이벤트
       └─ web hook (use-desktop-bridge)
           └─ 데스크톱 환경 감지 시:
               - window 포커스 X → window.campfireDesktop.showNotification(...)
               - window 포커스 O → 호출 안 함 (web 자체 toast가 보이므로)
                 ↓ IPC
            main process
               └─ new Notification({ title, body, icon }).show()
                  └─ 클릭 시 → BrowserWindow.show() + IPC로 navigate URL 전달
```

페이로드 예시:
```json
{
  "title": "재헌 (백엔드 1팀)",
  "body": "회의 직전에 슬라이드 한 번 봐줘",
  "payload": { "url": "/channels/<classId>/<channelId>?msg=<id>" }
}
```

**메시지 미리보기 노출 정책 (MVP)**: 알림 body에 메시지 본문 그대로 노출. 사용자 토글 없음 (구현 간편). Phase 2에 사용자 피드백 따라 "내용 미리보기 숨김" 설정 추가 검토. 첨부파일/이미지/이모지 일반 텍스트로 변환 (Markdown 포함).

### 7.2 Deep Link (`campfire://`)

- macOS: `Info.plist`의 `CFBundleURLSchemes`에 `campfire` 등록 (electron-builder가 자동 처리)
- Windows: 레지스트리 등록 (electron-builder가 자동 처리)
- main process: `app.setAsDefaultProtocolClient('campfire')`

흐름:
```
외부 (예: 이메일·슬랙) campfire://channel/<classId>/<channelId>
  └─ OS가 캠프파이어 데스크톱 앱 트리거
      └─ 첫 실행이면: 앱 시작 + URL을 process.argv 또는 'open-url' 이벤트로 받음
      └─ 이미 실행 중이면: single-instance lock으로 첫 인스턴스에 IPC 전달
          └─ BrowserWindow.show() + webContents.send('deep-link', url)
              └─ web bridge가 URL 파싱 → router.push(...)
```

`app.requestSingleInstanceLock()` 필수. 두 번째 인스턴스 실행 시 첫 인스턴스로 포커스 이동.

### 7.3 Badge / Unread Count

- macOS: `app.setBadgeCount(n)` → dock 빨간 점 + 숫자
- Windows: `BrowserWindow.setOverlayIcon(buffer, '<n>')` → taskbar overlay
- web 측 unread count 변화 시 IPC로 main에 전달
- 0이면 badge 제거

## §8 Auto-Update (Cloudflare R2 + silent)

### 8.1 Build & Publish Pipeline

```
git tag v1.x.x → push to origin
  └─ GitHub Actions (.github/workflows/desktop-release.yml)
      ├─ macOS-latest runner
      │   └─ pnpm --filter @campfire/desktop build:mac
      │       └─ electron-builder → 산출물:
      │           - Campfire-1.x.x-universal.dmg
      │           - Campfire-1.x.x-universal-mac.zip
      │           - latest-mac.yml
      └─ windows-latest runner
          └─ pnpm --filter @campfire/desktop build:win
              └─ electron-builder → 산출물:
                  - Campfire-Setup-1.x.x.exe (NSIS)
                  - latest.yml
       │
       ▼ aws-cli s3 cp (R2는 S3 호환)
  Cloudflare R2 bucket: campfire-desktop-releases/
       ├─ Campfire-1.x.x-universal.dmg
       ├─ Campfire-1.x.x-universal-mac.zip
       ├─ Campfire-Setup-1.x.x.exe
       ├─ latest-mac.yml
       └─ latest.yml
```

### 8.2 Update Detection

```typescript
// electron/auto-updater.ts
import { autoUpdater } from 'electron-updater';

autoUpdater.setFeedURL({
  provider: 'generic',
  url: 'https://desktop.<domain>/',  // R2 public bucket via custom domain
});

app.whenReady().then(() => {
  autoUpdater.checkForUpdates();           // 시작 시 1회
  setInterval(() => autoUpdater.checkForUpdates(), 6 * 3600 * 1000);  // 6h마다 재확인
});

autoUpdater.on('update-downloaded', () => {
  // silent: 사용자에게 prompt 안 띄움
  // 다음 실행 시 자동 교체
});
```

### 8.3 First Download (Onboarding)

운영 다운로드 페이지 (예: `https://<domain>/download`):
- macOS Apple Silicon → `Campfire-latest-arm64.dmg` (or universal)
- Windows → `Campfire-Setup-latest.exe`
- OS 자동 감지 + 직접 다운로드 링크
- "처음 macOS에서 실행 시 우클릭→열기" 안내 영상 (Phase 1 unsigned 한정)

## §9 Build & Distribution Detail

### 9.1 electron-builder.yml

```yaml
# 도메인 후보: campfire.likelion.net (확정 시 그대로 reverse-DNS 형태)
# 변경 가능성 있음. 도메인 확정 시 spec/plan 일괄 갱신.
appId: net.likelion.campfire
productName: Campfire
directories:
  output: out
files:
  - electron/**
  - assets/**
  - "!node_modules/**/*.{md,d.ts.map}"
mac:
  target:
    - target: dmg
      arch: [universal]
    - target: zip       # electron-updater가 zip 사용
      arch: [universal]
  category: public.app-category.education
  icon: assets/icon.icns
  hardenedRuntime: false   # Phase 1 unsigned
  entitlements: assets/entitlements.mac.plist
  extendInfo:
    NSCameraUsageDescription: "캠프파이어 화상 강의에서 카메라를 사용합니다"
    NSMicrophoneUsageDescription: "캠프파이어 화상 강의에서 마이크를 사용합니다"
win:
  target:
    - target: nsis
      arch: [x64]
  icon: assets/icon.ico
publish:
  provider: generic
  url: https://desktop.<domain>/
```

### 9.2 macOS Entitlements (camera/mic)

```xml
<!-- assets/entitlements.mac.plist -->
<plist><dict>
  <key>com.apple.security.device.camera</key><true/>
  <key>com.apple.security.device.microphone</key><true/>
</dict></plist>
```

### 9.3 dev / build / publish scripts

```jsonc
// apps/desktop/package.json
{
  "scripts": {
    "dev": "electron .",
    "build:mac": "electron-builder --mac",
    "build:win": "electron-builder --win",
    "publish:mac": "electron-builder --mac --publish always",
    "publish:win": "electron-builder --win --publish always"
  }
}
```

## §10 Out of Scope (Phase 2+)

- 시스템 트레이 / 메뉴바 상주 (Tier 3)
- 멀티 윈도우 (채널별 별창)
- PiP 비디오 (LiveKit 자체 제공)
- 자동 시작 (OS 부팅 시 백그라운드)
- 코드 서명 (사용자 피드백 후 검토)
- Linux 빌드
- 모바일 (Capacitor — 별 spec)
- 오프라인 모드 (어차피 채팅·영상은 네트워크 필수)
- 화면 공유 (LiveKit이 직접 처리, native 추가 불필요)

## §11 Success Criteria

MVP 검증:
- [ ] macOS Universal .dmg 1개로 Intel + Apple Silicon 모두 설치 가능
- [ ] Windows x64 .exe로 설치 가능
- [ ] 첫 실행 시 운영 web 정상 로드
- [ ] NextAuth 로그인 → 다음 실행 시 자동 로그인
- [ ] 채팅 / DM / LiveKit 비디오가 브라우저와 동일 동작
- [ ] 앱 백그라운드 시 OS 알림 발생, 알림 클릭 시 해당 채널로 점프
- [ ] `campfire://` 외부 링크 클릭 시 앱 열림 + 정확한 페이지 이동
- [ ] 새 release 태그 push → 다음 앱 실행 시 자동 업데이트 (사용자 액션 0)
- [ ] 두 번째 인스턴스 실행 시 첫 인스턴스로 포커스 이동 (single-instance lock)

## §12 Risks & Open Questions

| 위험 | 완화 |
|------|------|
| 자체 서명 cert (도메인 확보 전) → Electron이 invalid cert 거부 | **도메인 + Let's Encrypt 후 구현 착수**. spec/plan 작업은 도메인 대기 중에도 진행 |
| NextAuth cookie SameSite=Strict + Electron context 호환성 | 도메인 확보 후 1회 검증. 문제 시 cookie config 조정 또는 OAuth deep-link 흐름으로 fallback (Phase 2) |
| macOS unsigned 첫 실행 마찰 | 다운로드 페이지에 "우클릭→열기" 가이드 영상. 마찰 크면 Phase 2에 $99 서명 |
| Single-instance lock 누락 시 두 인스턴스 동시 실행 | `app.requestSingleInstanceLock()` 필수, electron-builder 기본은 비활성. 명시적 활성화 |
| 카메라/마이크 OS 권한 prompt | macOS Info.plist 명시 (entitlements 위 참조). 첫 LiveKit 통화 시 한 번 prompt |
| Cloudflare R2 비용 폭발 가능성 | 사용자 1만명 × 월 1회 업데이트 × 100MB = 1TB egress. 무료 한도(10GB/월) 초과 시 ~$10/월. 비용 모니터링 |
| Web에서 desktop bridge 호출 시 타입 안정성 | `apps/web/src/hooks/use-desktop-bridge.ts`에 wrapper로 캡슐화. 직접 `window.campfireDesktop` 접근 금지 |
| 운영 web의 CSP가 Electron context 차단 | `frame-ancestors 'self'`는 OK이나 `connect-src` 등 Electron 추가 origin 필요 시 nginx CSP 보강 |

## §13 Implementation Phases

writing-plans에서 다음 단계로 분해 예정. 각 phase 끝에 commit gate (`pnpm verify` + 동작 확인).

| Phase | 내용 | 예상 |
|-------|------|------|
| A | `apps/desktop/` 스캐폴딩 + Electron Hello World + monorepo 통합 | 1일 |
| B | BrowserWindow + URL 로드 + cookie 영속화 + 개발 흐름 (`pnpm dev`) | 1일 |
| C | IPC + preload + contextBridge + isDesktop 감지 (`use-desktop-bridge`) | 1일 |
| D | OS 알림 + Socket.io 이벤트 hook + 알림 클릭 라우팅 | 2일 |
| E | 딥링크 (`campfire://`) + single-instance lock + protocol handler | 1일 |
| F | Badge / unread count IPC | 0.5일 |
| G | electron-builder + macOS Universal + Windows x64 빌드 검증 | 1일 |
| H | Cloudflare R2 셋업 + GitHub Actions release workflow | 1일 |
| I | electron-updater 통합 + silent update E2E 검증 | 1일 |
| J | 운영 web `/download` 페이지 (OS 감지 + 직접 다운로드) + E2E 검증 + README | 1일 |

총 ~10일 (도메인 확보 대기 시간 별도). Phase A~F는 도메인 없어도 진행 가능 (localhost dev로). Phase G~J는 도메인 확보 후 검증.

## §14 Dependencies

새 dependency:
- `electron` (devDep) — 본체
- `electron-builder` (devDep) — 빌드/패키징
- `electron-updater` — 자동 업데이트
- `@types/electron` (devDep)
- (선택) `electron-log` — 디버깅용

기존 의존성에 의존:
- `packages/shared` — 타입/스키마 import (예: NotifyPayload, ChannelId)
- `apps/web` 의 hooks (web 측 bridge가 web 코드)
