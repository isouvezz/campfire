# 데스크톱 화면공유 소스 피커 설계 (TASK-6132)

> Windows/Linux 데스크톱(Electron) 앱에서 화면공유 시 화면/창을 고르는 커스텀 피커를 띄운다.

## 문제

PC(Windows) 앱에서 화면공유를 시작하면 "창/전체화면/탭 선택" 화면이 안 뜨고 항상 메인 디스플레이만 공유된다.

**근본 원인** (`apps/desktop/src/main/screenshare.ts`):
```js
ses.setDisplayMediaRequestHandler((_request, callback) => {
  desktopCapturer.getSources({ types: ['screen', 'window'] }).then((sources) => {
    const screen = sources.find((s) => s.id.startsWith('screen:')) ?? sources[0];
    callback(screen ? { video: screen } : {});   // 선택 UI 없이 첫 화면 자동 선택
  });
}, { useSystemPicker: true });
```
- `useSystemPicker: true`는 macOS 전용(SCContentSharingPicker). Windows(Electron 33)는 네이티브 피커가 없어 옵션이 무시되고, 핸들러가 첫 화면을 자동 선택한다.
- 주석에도 "커스텀 피커는 P1 후속에서 렌더러 UI로 확장"이라고 미구현 명시됨.

## 확정된 결정 사항

- **플랫폼**: Windows/Linux만 커스텀 피커. macOS는 `useSystemPicker`(네이티브) 그대로 유지.
- **소스**: 전체 화면(디스플레이별) + 개별 앱 창 모두.
- **오디오**: 피커에 "시스템 소리 공유" 체크박스 — **Windows에서만** 노출(Electron 콜백 `audio:'loopback'`은 Windows 전용). Linux는 영상만.
- **웹앱 무변경**: 웹앱은 이미 `setScreenShareEnabled(!isScreenOn, { audio: true })`(VideoRoom.tsx:1052)로 오디오를 요청하고 LiveKit이 `ScreenShareAudio`를 publish하므로, 시스템 오디오 부여는 메인 핸들러에서만 처리하면 된다.

## 아키텍처

데스크톱 앱은 원격 URL(campfire.likelion.net)을 단일 `BrowserWindow`에 로드한다. 따라서 피커는 **별도 로컬 모달 `BrowserWindow`**로 구현한다(원격 페이지/웹앱과 분리). 기존 `src/renderer/error.html` + `loadFile` 패턴을 그대로 따른다.

### 컴포넌트

**1. `src/main/screenshare.ts` (재작성)**
- `setDisplayMediaRequestHandler` 콜백에서:
  - `desktopCapturer.getSources({ types:['screen','window'], thumbnailSize:{width:320,height:180} })` (Electron 33은 thumbnailSize만으로 창 썸네일 반환; `fetchWindowThumbnails`는 미지원)
  - `openScreenPicker(getMainWindow(), sources, { allowAudio: process.platform === 'win32' })` 호출 → 선택 대기
  - 선택 결과로 `callback(...)`. 취소/실패 시 `callback({})`.
- `{ useSystemPicker: true }` 옵션 유지 → macOS 15+는 네이티브 피커가 처리(핸들러 미호출). 구 macOS·Windows·Linux는 핸들러 → 커스텀 피커.
- 순수 함수 분리(단위테스트 대상):
  ```ts
  export function screenShareAudio(withAudio: boolean, platform: NodeJS.Platform): 'loopback' | undefined {
    return withAudio && platform === 'win32' ? 'loopback' : undefined;
  }
  ```

**2. `src/main/screen-picker.ts` (신규)**
- `openScreenPicker(parent, sources, opts): Promise<{ sourceId: string; withAudio: boolean } | null>`
- frameless 자식 모달 `BrowserWindow` 생성(`parent`, `modal:true`, `frame:false`, `resizable:false`, 다크 배경, 전용 preload, `contextIsolation:true`, `sandbox:true`).
- `loadFile('dist/renderer/picker.html')` → `did-finish-load`에서 `webContents.send(IPC.pickerSources, { sources: serialized, allowAudio })`.
  - 직렬화: `{ id, name, type: id.startsWith('screen:') ? 'screen' : 'window', thumbnail: source.thumbnail.toDataURL() }`.
- 선택/취소 처리(중복 resolve 방지 `settled` 플래그):
  - `ipcMain.on(IPC.pickerChoose, onChoose)` — `event.sender === win.webContents`인 것만 수락. payload는 `{sourceId, withAudio}`(선택) 또는 `null`(취소) → `finish(payload)` 후 창 닫기.
  - `win.on('closed', () => finish(null))` — 부모 창 종료 등으로 모달이 닫힌 경우 폴백.
  - `finish(v)`: `settled` 가드 → `ipcMain.removeListener(IPC.pickerChoose, onChoose)` → 창 살아있으면 close → resolve(v).
- 비디오 소스 매핑은 **메인이 보유한 원본 sources 배열에서 `id`로 find** → callback에 원본 `DesktopCapturerSource` 전달.

**3. `src/preload/picker.ts` (신규)** → 빌드 시 `dist/picker-preload.js`
- `contextBridge.exposeInMainWorld('campfirePicker', { onSources(cb), choose(sourceId, withAudio), cancel() })`.
- `onSources`: `ipcRenderer.on(IPC.pickerSources, (_e, payload) => cb(payload))`.
- `choose(sourceId, withAudio)`: `ipcRenderer.send(IPC.pickerChoose, { sourceId, withAudio })`.
- `cancel()`: `ipcRenderer.send(IPC.pickerChoose, null)`.

**4. `src/renderer/picker.html` (신규)**
- 다크테마 모달 UI(바닐라 JS, React 없음). `campfirePicker.onSources`로 목록 받아:
  - "전체 화면" 섹션(type==='screen') + "창" 섹션(type==='window') 썸네일 카드 그리드. 카드 = 썸네일 + 이름(말줄임).
  - `allowAudio`이면 하단에 "시스템 소리 공유" 체크박스.
  - 카드 클릭 → `campfirePicker.choose(id, audioChecked)`.
  - Esc 또는 "취소" 버튼 → `campfirePicker.cancel()`.

**5. `src/main/ipc.ts` (수정)**
- `pickerSources: 'campfire:picker-sources'`, `pickerChoose: 'campfire:picker-choose'` 추가.

**6. `build.mjs` (수정)**
- preload 엔트리에 picker preload 추가:
  ```js
  await build({ ...common, entryPoints: ['src/preload/picker.ts'], outfile: 'dist/picker-preload.js', external: ['electron'] });
  ```
- `src/renderer` 복사는 기존 `cpSync`가 `picker.html`까지 포함.

## 데이터 흐름

```
웹앱: setScreenShareEnabled(true, {audio:true}) → getDisplayMedia
  → 메인: setDisplayMediaRequestHandler 콜백
    → desktopCapturer.getSources(screen+window, 썸네일)
    → openScreenPicker → 모달 BrowserWindow + IPC로 소스 전송
      → 사용자: 카드 선택 (+ Windows면 소리 체크)
    → ipcMain: {sourceId, withAudio}
  → source = sources.find(id===sourceId)
  → callback({ video: source, audio: screenShareAudio(withAudio, platform) })
  → LiveKit이 화면(+오디오) 트랙 publish
```

## 에러 / 엣지 케이스

- **취소/창 닫기**: `callback({})` 호출 → `getDisplayMedia`가 reject → 웹앱은 공유 미시작(LiveKit 기존 처리). 콜백 미호출 시 무한 대기하므로 모든 경로에서 반드시 호출.
- **getSources 실패**: `callback({})` + `console.error` 로그.
- **개별 창 + 오디오**: Windows loopback은 시스템 전체 오디오라 창 공유 시에도 동작은 하나 "그 창만의 소리"는 아님. 체크박스는 그대로 허용(시스템 오디오).
- **모달 다중 오픈 방지**: 진행 중 피커가 있으면 기존 것을 focus(동시 화면공유 요청은 비정상 케이스).
- **macOS 경로 무변경**: 핸들러는 공통이나 macOS 15+에선 네이티브 피커가 처리해 커스텀 모달이 뜨지 않음. 구 macOS는 커스텀 피커로 폴백(허용 가능한 동작).

## 테스트

- **단위(vitest, 메인)**: `screenShareAudio(withAudio, platform)` — `(true,'win32')→'loopback'`, `(true,'darwin')→undefined`, `(true,'linux')→undefined`, `(false,'win32')→undefined`. 소스 직렬화/그룹핑 헬퍼(순수 부분 분리 시) 테스트.
- **수동 QA(Windows 빌드)**: 화면공유 시작 → 피커 노출 → 전체화면/특정 창 선택 → 해당 소스가 공유됨. 소리 체크 시 시스템 오디오 동반. 취소 시 공유 미시작. 멀티모니터에서 각 디스플레이 선택.
- **회귀**: macOS 빌드에서 기존 네이티브 피커 동작 유지(커스텀 모달 미노출).

## 릴리스 전제 (코드와 별개)

데스크톱 앱 변경이라 **서명된 Windows 빌드 재배포**가 필요하다. 메모상 Windows 코드서명이 보류 상태이므로, 실제 사용자 배포 전 서명 방식(서명/미서명+경고) 결정이 선행되어야 한다. 코드 구현·머지는 이와 독립적으로 진행 가능.

## 비범위 (YAGNI)

- macOS 커스텀 피커(네이티브 유지).
- 브라우저 "탭" 단위 공유(Electron desktopCapturer 불가).
- 썸네일 실시간 갱신·검색·즐겨찾기.
- Linux 시스템 오디오(미지원).
- 화면공유 해상도/프레임레이트 옵션.
