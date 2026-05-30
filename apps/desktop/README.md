# @campfire/desktop

Campfire 데스크톱 앱(Electron 셸). 웹앱(`campfire.likelion.net`)을 감싸 네이티브
알림·트레이·미읽음 뱃지·딥링크(SSO)·자동시작·자동업데이트를 제공합니다.

## 개발 (dev)

```bash
# 메인/프리로드 번들 → Electron 기동
pnpm --filter @campfire/desktop dev
```

`dev`는 `node build.mjs && electron dist/main.js`입니다. 빌드 후 곧바로 앱을 띄웁니다.

로드할 웹 URL은 기본 `https://campfire.likelion.net`이며, staging/local 전환은
환경변수로 합니다.

```bash
CAMPFIRE_APP_URL=http://localhost:3000 pnpm --filter @campfire/desktop dev
```

## 빌드 (build)

```bash
# 번들만 생성(dist/main.js, dist/preload.js, dist/renderer/*)
pnpm --filter @campfire/desktop build

# 설치 패키지(서명 없음, 로컬 검증용)
pnpm --filter @campfire/desktop pack       # --dir, 설치본 없이 디렉터리

# 배포 산출물(dmg/zip/nsis)
pnpm --filter @campfire/desktop dist
```

`build.mjs`는 esbuild로 main·preload를 번들하고, `src/renderer`(예: `error.html`)를
`dist/renderer`로 복사합니다. `dist/**`만 electron-builder `files`에 포함됩니다.

## 서명·공증 (signing / notarization)

CI(`.github/workflows/desktop-release.yml`)에서 GitHub Secrets로 주입합니다.
로컬 서명 시에도 동일 env를 export하면 됩니다.

### macOS

| env | 설명 |
| --- | --- |
| `CSC_LINK` | Developer ID Application 인증서(.p12)를 base64로 인코딩한 값 또는 경로 |
| `CSC_KEY_PASSWORD` | 위 .p12 비밀번호 |
| `APPLE_API_KEY` | App Store Connect API 키(.p8) 경로 (공증용) |
| `APPLE_API_KEY_ID` | API 키 ID |
| `APPLE_API_ISSUER` | API issuer UUID |

공증은 `afterSign: notarize.cjs` 훅에서 수행합니다(`hardenedRuntime: true`,
`build/entitlements.mac.plist`).

### Windows

| env | 설명 |
| --- | --- |
| `WIN_CSC_LINK` | 코드서명 인증서(.pfx)를 base64로 인코딩한 값 또는 경로 |
| `WIN_CSC_KEY_PASSWORD` | 위 .pfx 비밀번호 |

> CI 워크플로의 매트릭스에서는 mac 스텝이 `CSC_LINK`/`CSC_KEY_PASSWORD`로
> `MAC_CSC_*` 시크릿을, win 스텝이 `WIN_CSC_*` 시크릿을 받습니다.

## 릴리스 (release)

`desktop-v*` 태그를 push하면 `desktop-release` 워크플로가 mac(macos-14) +
win(windows-2022) 매트릭스로 빌드·서명·공증·퍼블리시합니다.

```bash
# 예: 0.1.0 릴리스
git tag desktop-v0.1.0
git push origin desktop-v0.1.0
```

스테이징 검증은 임시 태그(예: `desktop-v0.1.0-rc.1`)로 같은 파이프라인을 돌려
구버전이 신버전을 받는지 확인합니다.

## 업데이트 피드 (auto-update)

`electron-builder.yml`의 `publish`는 OCI Object Storage 공개 버킷을 가리킵니다.

```yaml
publish:
  provider: generic
  url: https://objectstorage.ap-seoul-1.oraclecloud.com/n/<namespace>/b/campfire-desktop/o
```

> **TODO:** `<namespace>`는 OCI 테넌시 Object Storage 네임스페이스로 치환해야
> 합니다(`oci os ns get`). 버킷·자격증명 확정 전까지 placeholder입니다.

피드 산출물: `latest-mac.yml` / `latest.yml`(win)과 `*.zip`(mac 자동업데이트는
zip 필수) / `*.nsis`. 위 URL prefix 아래에 업로드됩니다.

> **퍼블리시 방식 미확정:** electron-builder `generic` provider는 S3 호환 업로드가
> 아니므로 OCI 버킷에 직접 push하지 못할 수 있습니다. 이 경우 워크플로를
> `--publish never` + 별도 `oci os object put` 업로드 스텝으로 교체합니다
> (워크플로 하단 주석 참조). 토큰/엔드포인트 확정 시 둘 중 동작하는 쪽으로 결정.

## 아이콘 자산 (pending)

`build/icon.*`(mac `.icns`, win `.ico`, 그리고 트레이/뱃지용 PNG)이 아직
플레이스홀더입니다. 디자인 확정 시 `apps/desktop/build/`에 교체 필요.

## macOS 화면 녹화 권한

macOS는 화면공유 시 **화면 녹화(Screen Recording)** 권한을 요구합니다. 최초 공유
시도 시 시스템 환경설정 > 개인정보 보호 및 보안 > 화면 녹화에 Campfire를 추가하고
앱을 재시작해야 소스가 보입니다. (카메라/마이크는 `extendInfo`의 usage description으로
프롬프트가 노출됩니다.)

## 수동 QA 매트릭스 (macOS + Windows)

릴리스 전 두 OS에서 각 항목을 확인합니다.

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
