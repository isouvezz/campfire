# 모바일 Phase 1 — 콜드스타트 구현 플랜

> 로드맵: `docs/superpowers/specs/2026-06-02-mobile-near-native-roadmap.md`
> 목표: 런치 시 흰 화면 제거 + 초기 번들·하이드레이션 단축으로 "앱처럼 즉시 뜬다" 체감. 데스크톱 무수정, 전부 가산·롤백 가능.

## 검증 경계 (중요)
- **WS-A 코드 스플리팅**: 이 환경에서 `build`/`typecheck`로 검증 가능 → 서브에이전트로 구현·검증.
- **WS-B 스플래시**: 네이티브 리소스 + iOS/Android 빌드 필요 → 코드/설정은 작성하되 **실기기 QA는 오너 머신**.
- **WS-C 서비스워커**: 캐시 stale 위험(풋건) + 실기기 검증 필요 → **보수적으로, 가장 마지막**. Phase 1 내에서도 분리 출시.

순서: **WS-A → WS-B → WS-C**.

---

## 야간 자율 배치 결과 (2026-06-02)

데스크톱 무수정·`isNativeMobile()` 게이팅·항목별 1커밋 원칙으로 진행. **완료(코드+typecheck clean+웹 회귀 없음 확인)**, 단 네이티브 동작은 기기 QA 필요:

| 항목 | 커밋 | 상태 | 비고 |
|---|---|---|---|
| WS-B 네이티브 스플래시 | `b0b904e3` | ✅ 코드 | 런치 흰화면 제거. 첫 데이터 페인트 후 hide + 4s 안전 타임아웃. `registerPlugin`로 미설치 패키지 타입 우회 |
| 햅틱(롱프레스·리액션) | `ebeccae7` | ✅ 코드 | LIGHT impact, fire-and-forget |
| StatusBar 다크 스타일 | `0dfdb2e7`→`34236711` | ✅ 코드 | **주의: 서브에이전트가 Style 거꾸로 골라 직접 정정**(다크앱=Style.DARK=흰 텍스트). 게이팅이라 브라우저로 못 잡는 버그였음 |

**검증**: 세 항목 모두 `isNativeMobile()` 게이팅이라 브라우저 에뮬에선 inert → `:3100` 모바일뷰에서 앱 정상 렌더 확인(웹 회귀 0). typecheck clean.
**기기 QA 필요(공통 오너 단계)**: `pnpm install`(플러그인 fetch) → `pnpm exec capacitor-assets generate`(스플래시 이미지) → `cap sync` → 에뮬/기기에서 스플래시·햅틱·status bar 확인.

### 다음 우선순위 백로그 (검토 후 진행 권장)
검증가능성·위험도로 분류. 야간엔 안전한 네이티브 가산만 진행했고, 아래는 감독 하 또는 기기 환경에서 권장:

- **[기기 QA 우선]** 위 3개 네이티브 항목 실기기 확인 → 통과 시 그대로 가치.
- **[감독 권장·웹]** content-visibility로 메시지 리스트 페인트 개선 — 가상화 대체책이나 **스크롤 앵커링 리스크**(오너 스크롤 트라우마)라 감독 하 + 실측 검증 필요.
- **[감독 권장·웹]** 제스처(엣지 스와이프 사이드바, 스와이프 답글) — 스크롤 충돌 리스크.
- **[감독 권장·웹]** 네이티브풍 라우트 전환(slide push/pop) — 잰크 리스크.
- **[기기 필요]** 안드로이드 하드웨어 백버튼(`@capacitor/app`) — exitApp 분기라 무검증 위험, 기기서.
- **[보류]** 하단 탭바 — 탭이 chat/video 둘뿐이라 저가치. 이미지 CLS 완전수정 — 스키마 마이그레이션(Review Gate) 필요. 메시지 행 memo — 이미 적용됨.

---

## WS-A. 코드 스플리팅 (측정 기반 재초점)

### 측정 결과 (2026-06-02 빌드)
- 채팅 라우트 **First Load JS ≈ 103kB로 이미 작음**(라우트별 437B + 공유 102kB). LiveKit(464KB·1.2MB 청크)·lowlight(5.7MB 청크) 등 거대 의존성은 **이미 비동기 청크**(초기 로드 밖). → 프레임워크 레벨 코드스플릿이 이미 양호.
- 따라서 **모달 수동 분리(ClassSettings·Search·Recordings)는 콜드스타트 실익 미미 → 드롭**(YAGNI).
- **진짜 레버**: `VideoPanel`이 항상 마운트인데 `VideoRoom`(LiveKit 본체)을 **정적 import** → 화상 미사용 채팅 세션에도 LiveKit이 하이드레이션 시 eager 로드됨.

### 시도 → 무효 확인 → 되돌림 (커밋 `d0962123`)
- `VideoRoom`/`VoiceRoom`을 `next/dynamic`으로 전환 시도(`bd5f9bf2`,`32340fb7`).
- **모바일뷰 런타임 테스트(:3100) + 정적 import 분석으로 무효 확인**:
  - 채팅 화면만 떠도 `livekit-client`·`@livekit/components-react` 청크가 로드됨.
  - 원인: 항상 마운트되는 `VideoPanel`이 `VideoRoom` 외에 **`BreakoutRoomView`(→`@livekit/components-react`)·`LecturePrejoin`을 정적 import**, 또 `useParticipantEvents` 등이 `livekit-client`를 정적 import. → VideoRoom 하나만 지연해도 LiveKit이 채팅에서 안 빠짐. (프로덕션도 동일 — 정적 그래프)
- 효과 없이 LiveKit 연결 경로에 인다이렉션만 추가 → **net-negative라 원복**.
- **결론: WS-A(코드 스플리팅) 드롭.** 초기 First Load는 이미 ~103kB로 작고, LiveKit을 진짜 빼려면 VideoRoom+BreakoutRoomView+LecturePrejoin 전부 dynamic化 + 화상/브레이크아웃/프리조인/강의 QA 필요한데 보상(하이드레이션 parse 비용)이 작아 비권장.

### Phase 1 재정의
콜드스타트 체감 통증은 번들이 아니라 **흰 화면** → **WS-B(스플래시)가 Phase 1의 핵심**. (WS-C 서비스워커는 보조.)

---

### (드롭됨) 원안: 모달 수동 분리
> 측정 결과 실익 미미로 보류. 아래는 참고용.

### A0. 베이스라인 측정
- [ ] `pnpm --filter @campfire/web build` 후 첫 진입 라우트의 First Load JS / 주요 청크 크기 기록(빌드 출력). 비교 기준 확보.

### A1. 후보 식별 (먼저 조사)
- [ ] AppShell 및 패널에서 항상 top-level import 되지만 초기에 불필요한 무거운 컴포넌트 목록화:
  - 후보: `ClassSettingsModal`, `SearchModal`/`SearchResultsView`, `ClassMonitoringView`(recordings), `KeyboardShortcutsModal`, `DailyPopupViewer`.
  - ⚠️ **VideoPanel/VoicePanel 주의**: 현재 `h-0 overflow-hidden`으로 **항상 마운트**되어 LiveKit 연결을 유지할 수 있음. 지연 로딩 시 연결 lifecycle이 깨질 수 있으니 **함부로 dynamic 처리 금지** — 마운트 의존성 확인 전까지 제외. (별도 조사 결과로 판단)
- [ ] 각 후보가 (a) 모달/조건부 렌더라 초기에 안 보이는지, (b) 마운트 상태에 의존하는 부수효과가 없는지 확인.

### A2. 안전한 후보부터 dynamic 전환 (모달류)
대상 예: `ClassSettingsModal`. 패턴:
```tsx
// 변경 전: import { ClassSettingsModal } from '@/components/ui/ClassSettingsModal';
import dynamic from 'next/dynamic';
const ClassSettingsModal = dynamic(
  () => import('@/components/ui/ClassSettingsModal').then((m) => m.ClassSettingsModal),
  { ssr: false },
);
```
- [ ] 모달은 `{isOpen && <Modal/>}`로 조건부 렌더되므로 `ssr:false` + 첫 오픈 시 로드가 안전.
- [ ] named export면 `.then((m) => m.X)`로 매핑. default export면 그대로.
- [ ] 전환 후 `pnpm --filter @campfire/web typecheck` clean, `build` 성공, 해당 기능 수동 오픈 동작(개발 서버) 확인.
- [ ] 후보별로 **1 커밋씩**(독립 롤백). 예: `perf(web): ClassSettingsModal 지연 로딩`.

### A3. 측정·정리
- [ ] A0 대비 First Load JS 감소 기록. 효과 없는 전환은 되돌림(YAGNI).
- [ ] 데스크톱 회귀 없음 확인(모달 오픈/검색/설정 정상).

---

## WS-B. 네이티브 스플래시 (코드/설정 작성 · 실기기 QA는 오너)

런치~첫 페인트 사이 흰 화면을 브랜디드 스플래시로 가린다.

### B1. 플러그인·설정
- [ ] `apps/mobile`에 `@capacitor/splash-screen` 추가(버전 6.x, 다른 Capacitor 플러그인과 정렬).
- [ ] `capacitor.config.ts` plugins에 추가:
```ts
SplashScreen: {
  launchAutoHide: false,        // 웹이 준비 신호 줄 때까지 유지
  backgroundColor: '#1e1f22',   // 앱 배경과 일치
  showSpinner: false,
  // iOS fade
  launchFadeOutDuration: 200,
},
```
- [ ] 스플래시 리소스 생성: `pnpm exec capacitor-assets generate`(기존 아이콘 파이프라인과 동일, `assets/` README 참조) → iOS/Android 스플래시 이미지. `cap sync`.

### B2. 웹에서 hide 호출 (네이티브 전용)
- [ ] `mobile-bridge.ts`에 `hideSplash()` 추가: 네이티브에서만 `@capacitor/splash-screen`의 `SplashScreen.hide({ fadeOutDuration: 200 })` 호출.
- [ ] `AppShell`에서 **첫 의미있는 페인트 후** 1회 호출. 기준: 초기 클래스/채널 데이터가 로드되어 첫 화면이 그려진 시점(예: classes 로드 완료 + 첫 렌더 후 `requestAnimationFrame`). 실패/타임아웃 안전망으로 마운트 후 최대 N초 뒤 강제 hide.
- [ ] `isNativeMobile()` 가드로 데스크톱·모바일웹 무영향.

### B3. 검증 (오너 머신)
- [ ] iOS/Android 빌드 후 실기기: 런치 → 브랜디드 스플래시 유지 → 앱 첫 화면에서 자연스러운 페이드 아웃. 흰 화면 없음.
- [ ] 느린 네트워크에서 스플래시가 과도하게 오래 걸리지 않는지(안전망 타임아웃 동작) 확인.

---

## WS-C. 서비스워커 셸 캐싱 (가장 마지막 · 보수적)

재실행 페인트 가속 + 일시 오프라인 내성. **stale 콘텐츠 위험**이 커서 보수적으로.

### C1. 설계 가드
- [ ] 캐싱 대상은 **정적 셸 자산만**(`/_next/static/*`, 폰트, 아이콘) — cache-first.
- [ ] HTML/문서·API 응답은 **항상 network-first**(또는 캐시 안 함) → 콘텐츠 staleness 방지.
- [ ] SW 버전·즉시 활성화(skipWaiting/clientsClaim) + 배포 시 캐시 무효화 전략 명시.
- [ ] ⚠️ SW는 출처(origin) 전체에 적용되어 **데스크톱 웹 사용자에게도 영향** → 안전한 자산-only 정책으로 한정하고, 단계적(소수 자산부터) 롤아웃.

### C2. 구현
- [ ] next-pwa 또는 경량 커스텀 SW 중 택1(조사 후 결정). 등록은 native/모바일웹 동일하게 적용하되 정책은 자산-only.
- [ ] 빌드 성공·SW 등록 확인.

### C3. 검증 (오너 머신/스테이징)
- [ ] 재실행 페인트 개선 측정.
- [ ] **배포 후 새 버전이 즉시 반영되는지(stale 안 됨)** 반드시 확인 — staleness 회귀 0이 합격 기준.
- [ ] 일시 오프라인에서 셸 로드 확인.

---

## Phase 1 완료 기준
- WS-A 빌드 출력상 First Load JS 측정 감소 + 데스크톱 회귀 0.
- WS-B 실기기에서 런치 흰 화면 제거(오너 QA 통과).
- WS-C 자산 캐싱 동작 + **콘텐츠 staleness 회귀 0**(오너/스테이징 QA 통과).
- 전 항목 `isNativeMobile()`/자산-only로 게이팅되어 즉시 롤백 가능.
