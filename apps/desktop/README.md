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

`.github/workflows/desktop-release.yml`(`desktop-v*` 태그)에서 GitHub Secrets로
주입합니다. **인증서/계정 조달이 선행 조건**(아래)이고, 시크릿이 전부 등록돼야
서명됩니다(미등록 시 mac은 실패, win은 미서명 no-op).

### macOS — Apple Developer Program ($99/년)

1. **Developer ID Application** 인증서 발급(Mac App Store 외 직접 배포용) → `.p12` export
2. **App Store Connect API 키**(공증용): `.p8` + Key ID + Issuer ID

| Secret | 설명 |
| --- | --- |
| `MAC_CSC_LINK` | Developer ID Application 인증서(.p12)를 base64 인코딩 |
| `MAC_CSC_KEY_PASSWORD` | 위 .p12 비밀번호 |
| `APPLE_API_KEY_P8` | App Store Connect API 키 `.p8` **파일 내용**(워크플로가 파일로 복원) |
| `APPLE_API_KEY_ID` | API 키 ID |
| `APPLE_API_ISSUER` | API issuer UUID |

공증은 electron-builder 네이티브(`mac.notarize: true`, notarytool)가 수행하며
**앱 + dmg 모두 공증·스테이플**한다(`hardenedRuntime: true`, `build/entitlements.mac.plist`).
자격은 `APPLE_API_KEY`(=`.p8` **경로**)·`APPLE_API_KEY_ID`·`APPLE_API_ISSUER`이며,
워크플로가 `APPLE_API_KEY_P8`을 파일로 써서 `APPLE_API_KEY` 경로를 주입한다.

### Windows — Azure Trusted Signing (클라우드, 하드웨어 토큰 불필요)

> 2023년 6월부터 OV 인증서는 파일(.pfx)이 아닌 하드웨어 토큰/클라우드 HSM에만
> 발급되므로, CI 자동서명을 위해 Azure Trusted Signing(MS 관리형 클라우드 서명)을 사용한다.

**선행 셋업**(Azure 포털):
1. **Trusted Signing 계정**(Code Signing Account) 생성(지원 리전)
2. **인증서 프로필**(Public Trust) 생성 — 조직 신원 검증 필요
3. **Entra 앱 등록(서비스 주체)** + 클라이언트 시크릿, 계정에 역할
   **`Trusted Signing Certificate Profile Signer`** 부여

| Secret | 설명 |
| --- | --- |
| `AZURE_TENANT_ID` / `AZURE_CLIENT_ID` / `AZURE_CLIENT_SECRET` | 서비스 주체(서명 권한) |
| `AZURE_TS_ENDPOINT` | 예: `https://eus.codesigning.azure.net` |
| `AZURE_TS_ACCOUNT` | Trusted Signing 계정명 |
| `AZURE_TS_PROFILE` | 인증서 프로필명 |

서명은 electron-builder `win.sign: sign-win.cjs` 커스텀 훅이 패키징 중 호출해
`signtool` + Trusted Signing dlib로 각 산출물을 서명한다(해시 계산 전에 서명되어
`latest.yml`/blockmap이 서명본 기준으로 생성 → 자동업데이트 정합). 워크플로가
dlib·signtool·메타데이터를 셋업한다. **SmartScreen 평판**은 다운로드가 쌓이며
해소(즉시 해제는 EV 필요).

### 공통 — OCI 업로드

`generic` provider는 OCI에 직접 push 못 하므로 빌드는 `--publish never`,
업로드는 워크플로의 `oci os object put` 스텝이 담당.

| Secret | 설명 |
| --- | --- |
| `OCI_CLI_USER` / `OCI_CLI_TENANCY` / `OCI_CLI_FINGERPRINT` | OCI API 자격 |
| `OCI_CLI_KEY_CONTENT` | OCI API 개인키(PEM 내용) |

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

## 미서명 빌드 + 수동 배포 (현재 상태)

인증서가 아직 없어 정식 `desktop-release` 파이프라인 대신 **미서명 빌드**를 수동
배포 중입니다. macOS는 Gatekeeper, Windows는 SmartScreen 경고가 뜹니다(우클릭→열기
또는 `xattr -dr com.apple.quarantine`, Windows는 "추가 정보→실행").

### macOS (arm64 + x64) — 로컬 빌드

```bash
pnpm --filter @campfire/desktop build
pnpm --filter @campfire/desktop exec electron-builder --mac dmg zip --arm64 --x64 --publish never
# 산출물: apps/desktop/release/Campfire-0.1.0-arm64.dmg (Apple Silicon)
#         apps/desktop/release/Campfire-0.1.0.dmg       (Intel x64)
#         + *-mac.zip(자동업데이트용) + latest-mac.yml
```

### Windows (x64) — CI 빌드

macOS에선 wine 없이 nsis 빌드가 안 되므로 GitHub Actions windows 러너를 씁니다.
`.github/workflows/desktop-win-build.yml`이 `desktop-build-*` 태그 push로 트리거됩니다.

```bash
git tag desktop-build-1 && git push origin desktop-build-1   # CI 트리거
gh run download <run-id> --name campfire-win-unsigned --dir /tmp/win
# 산출물: "Campfire Setup 0.1.0.exe" + .blockmap + latest.yml
```

### OCI 업로드

```bash
NS=cnjym6jpawby; B=campfire-desktop; R=ap-seoul-1
oci os object put --bucket-name $B --namespace $NS --region $R --file "<파일>" --name "<파일>" --force
# 공개 URL: https://objectstorage.ap-seoul-1.oraclecloud.com/n/$NS/b/$B/o/<파일>
```

dmg/exe(설치본) + `*-mac.zip`(mac 자동업데이트 필수) + blockmap + `latest-mac.yml`/`latest.yml`(피드)
전부를 같은 prefix에 올립니다.

## 업데이트 피드 (auto-update)

`electron-builder.yml`의 `publish`가 위 OCI 공개 버킷을 가리킵니다(namespace
`cnjym6jpawby` 확정).

```yaml
publish:
  provider: generic
  url: https://objectstorage.ap-seoul-1.oraclecloud.com/n/cnjym6jpawby/b/campfire-desktop/o
```

> electron-builder `generic` provider는 OCI에 직접 push하지 못하므로 빌드는
> `--publish never`로 산출물만 만들고, 위 `oci os object put`으로 수동 업로드합니다.
> 정식 서명 릴리스 시 `desktop-release.yml`에 OCI 업로드 스텝을 넣어 자동화 예정.

## 아이콘 자산

`build/icon.png`(1024×1024)에서 electron-builder가 mac `.icns` · win `.ico`를
빌드 시 자동 생성합니다(트레이는 18×18로 리사이즈). 별도 `.icns`/`.ico` 커밋 불필요.

> **TODO:** 현재 `icon.png`에 Gemini 생성 워터마크(✦, 우하단)가 남아 있어 정식
> 배포 전 워터마크 없는 에셋으로 교체해야 합니다.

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
