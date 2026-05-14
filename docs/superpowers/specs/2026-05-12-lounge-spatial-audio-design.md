# Lounge (Spatial Audio) Design

> 작성일: 2026-05-12 / 작성: 자율 에이전트 (재헌 검토 대기)

## 1. 목표

본강의(강의 탭)와 별개로, 프로젝트·조별 활동 시간에 **자유 이동 + 근접 음성/얼굴**이 자연스럽게 일어나는 공간을 제공한다. LiveKit 셀프호스팅 인프라(VM.Standard.A1.Flex 16 OCPU, 64 GB)를 그대로 활용한다.

## 2. 범위

### 포함
- 클래스당 1개 영구 라운지. 강의 탭 옆에 **"라운지" 탭** 추가
- 단일 spatial 룸 안에서 자유 이동, 근접 사용자끼리 음성·얼굴 노출
- 강의 탭과 **상호 배타** (한쪽 join 시 다른 쪽 자동 leave + 진입 차단)
- 권한자(강사/보조강사/매니저) 도구: 메가폰, 조감 grid, viewport zoom out, 영역 청취, 텔레포트
- **맵 프리셋 5종** (garden/cafe/office/library/hub) — 강사/매니저가 클래스 설정에서 선택
- **캐릭터 프리셋 6-12종 + 색상 (hue-rotate) 커스터마이즈** — 사용자가 라운지 진입 시 선택, 이후 변경 가능
- 모바일: touch drag 이동, 비디오 패널 default OFF/collapsible
- iOS Safari PannerNode 미지원 시 GainNode fallback

### 제외 (후속 phase 또는 영구 제외)
- 캐릭터 풀 커스터마이즈 (avatar maker — 모자/옷/표정 파츠) — Phase 3
- 맵 커스텀 이미지 업로드 (관리자/강사 직접 업로드) — Phase 2
- 위치 영속화 (매 입장 시 default 위치)
- 임시방 / 룸 여러 개 / Zone 배치
- 녹화
- 게임 요소 (BoomBox 같은 인터랙션)

## 3. 사용자 시나리오

### S1. 강사 — 조별 활동 안내
1. 강의 끝 → 강의 탭 leave
2. 라운지 탭 클릭 → "입장" 버튼 (현재 8명 활동 중 표시)
3. 라운지 입장. default 위치에 본인 캐릭터 스폰
4. 메가폰 ON → "이제 조별 활동 시작합니다" 발화. 위치 무관 전체 청취 가능
5. 메가폰 OFF → spatial 모드 복귀
6. 텔레포트(클릭)로 1조 자리 이동 → 그 조 음성 듣고 피드백
7. 조감 grid 토글 → 100명 얼굴 그리드로 분위기 파악

### S2. 학생 — 조별 활동 참여
1. 강의 끝 → 강의 탭 자동 leave (강사 안내에 따라)
2. 라운지 탭 → 입장
3. 캐릭터 방향키/터치로 우리 조 자리 이동
4. 가까이 모인 조원 음성 들리기 시작. 우측 패널에 조원 얼굴 표시
5. 다른 조 지나가도 그 조 음성 안 들림 (거리 감쇠)
6. 활동 종료 → 라운지 leave (또는 강의 탭 join 시 자동 leave)

### S3. 모바일 사용자
1. 라운지 입장. 비디오 패널 default OFF
2. touch drag으로 캐릭터 이동
3. spatial 거리 기반 GainNode 볼륨 fade (PannerNode 무효 환경)
4. 우측 패널 collapse 토글로 필요 시 비디오 ON

## 4. 아키텍처

### 4.1 LiveKit 룸
- 룸 이름: `class-{classId}-lounge`
- 강의 탭 룸 `class-{classId}`와 별도 인스턴스
- 자동 녹화 OFF (강의 탭은 egress hook으로 자동 녹화 → 라운지는 webhook 분기로 skip)

### 4.2 위치/애니메이션 동기화
- **LiveKit DataChannel (LOSSY)**, 100ms 간격 broadcast
- payload (JSON):
  ```ts
  { channelId: 'position' | 'animation', payload: { x, y } | AnimationState }
  ```
- 데모 NetcodeController 패턴 그대로 차용
- 100명 × 10 pps × 99 fanout = ~99K relayed packets/sec — SFU 부담 미미

### 4.3 맵 사양 (Phase 1 MVP)
- **맵 사이즈: 6400 × 3600 px (16:9)** — 100명 수용 시에도 시각적·공간적 여유 확보
  - 산정 근거: 청취 그룹 영역 ~500px 직경 × 10×10 분리 가능 + 여유 마진
- **viewport: 1280 × 720 px** (브라우저 영역 전체 stretching, 본인 중심 카메라 follow)
- **카메라**: 본인 캐릭터 중앙 고정. 맵 가장자리 도달 시 카메라 stop (보더 표시)
- **권한자 zoom out**: scale 0.3-0.4× → 맵 거의 전체 viewport에 축소 표시
- **이동 속도**: 350 px/sec (대각선 ~500 px/sec). 맵 끝~끝 횡단 ~18초
- **캐릭터 sprite**: 32 × 32 px (frame). 닉네임 14px text, 캐릭터 머리 위 표시
- **랜덤 스폰 영역**: x ∈ [50, 6350], y ∈ [50, 3550] 안 균등 분포
- 자산 PNG: 1920×1080 base → 클라이언트에서 6400×3600으로 tile 또는 stretch (자산 제작 시 1920×1080 또는 6400×3600 양쪽 검토)

### 4.4 Spatial Audio
- 클라이언트 측 Web Audio PannerNode (desktop) / GainNode (mobile)
- LiveKit `setSubscribed(boolean)` selective subscription — `maxHearableDistance` 내 사용자만 subscribe
- 임계값 (Phase 1 MVP 기본값):
  - **`maxHearableDistance` = 300** (canvas 단위, 맵 6400 대비 1:21 비율)
  - PannerNode: `refDistance=120, maxDistance=600, rolloffFactor=2, distanceModel='exponential'`
  - GainNode (mobile): 60px↓ 풀볼륨, 60–300px 선형 감쇠, 300px+ mute
- subscribe toggle hysteresis: 0.5초 debounce + 임계값 안쪽/바깥쪽 다르게(예: in=280, out=320)

### 4.5 비디오
- 모든 참가자가 비디오 publish (default ON, 학생 모바일은 OFF)
- 우측 패널은 거리순 sort 후 상위 **6-8명**만 subscribe (LiveKit `setSubscribed`)
- simulcast lowest layer + adaptiveStream
- 조감 grid 모드에서는 전체 subscribe (강의 탭과 동일 패턴)

### 4.6 클래스 레벨 탭 구조 변경
- 현재 `TabId = 'chat' | 'video'`
- 변경: `TabId = 'chat' | 'video' | 'lounge'`
- TabBar에 라운지 탭 추가 (아이콘: `Users` 또는 `Coffee`)

### 4.7 상호 배타 가드
- LoungeRoom 컴포넌트 mount 시 강의 탭 connection state 확인
- 둘 다 join 시도하면 toast 안내 + 입장 차단 (또는 한쪽 자동 leave 안내)

## 5. 컴포넌트 구조

```
apps/web/src/features/lounge/
├── components/
│   ├── LoungePanel.tsx          (탭 진입 화면 — 미연결 시 입장 CTA + 현재 인원수)
│   ├── LoungeRoom.tsx           (LiveKitRoom + 컨트롤러들 wrapping)
│   ├── LoungeViewport.tsx       (Canvas 2D, 맵 + 캐릭터 렌더링, 입력 처리)
│   ├── LoungeCharacterPicker.tsx (캐릭터 선택 + 색상 hue-rotate 슬라이더 모달)
│   ├── NearbyVideoPanel.tsx     (우측 패널, "근접/전체" 탭 — 근접 탭: 거리순 6-8명 비디오, 전체 탭: 라운지 입장자 전체 list)
│   ├── BirdsEyeGrid.tsx         (조감 모드 grid, 강의 탭의 grid 컴포넌트 재사용/포팅)
│   ├── LoungeControlBar.tsx     (마이크/카메라 + 캐릭터 변경 + 권한자 도구 토글)
│   └── PowerToolBar.tsx         (메가폰·조감·zoom out·영역 청취·텔레포트 UI — 권한자만)
├── controllers/
│   ├── SpatialAudioController.tsx   (PannerNode/GainNode, demo 발췌)
│   ├── PositionSyncController.tsx   (DataChannel send/receive, 100ms tick)
│   ├── MyCharacterController.tsx    (입력 → 본인 좌표 업데이트)
│   ├── RemoteCharactersController.tsx (원격 좌표 → 렌더)
│   └── useTrackPositions.tsx        (track + position 결합)
├── hooks/
│   ├── useLoungeConnection.ts       (token fetch + 상호 배타 가드)
│   ├── useLoungeRoster.ts           (현재 인원수, 입장 CTA용)
│   ├── useLoungeProfile.ts          (본인 character/color 상태 + REST 저장)
│   └── usePowerTools.ts             (메가폰 / 조감 / 텔레포트 등 토글 상태)
└── lib/
    ├── geometry.ts                  (거리 계산, 임계값 hysteresis)
    ├── spatial-defaults.ts          (maxHearableDistance, panner constants)
    └── lounge-presets.ts            (맵 5종 + 캐릭터 6-12종 enum + 메타데이터)
```

서버 측:
```
apps/web/src/app/api/v1/livekit/lounge/
└── token/route.ts                    (room=class-{classId}-lounge, role-based grants)
apps/web/src/app/api/v1/users/me/lounge-profile/
└── route.ts                          (PUT: character/color 저장)
```

### 정적 자산
```
apps/web/public/lounge/
├── maps/
│   ├── garden.png    (6400x3600 또는 base 1920x1080 → 4× tile, ~500KB)
│   ├── cafe.png
│   ├── office.png
│   ├── library.png
│   └── hub.png
├── characters/
│   ├── char-01.png   (sprite sheet 64x64, walk/idle 4-direction)
│   ├── char-02.png
│   ├── ...
│   └── char-12.png   (총 8-12종, 라이선스 안전한 자산만)
└── LICENSE.md        (각 자산 출처/라이선스/저작자 명시)
```

### 자산 sourcing 전략 (Phase 1 MVP 확정)

**캐릭터: Kenney.nl CC0 sprite**
- 출처: <https://kenney.nl/assets> (Toon Characters / Platformer Pack Redux / 유사 sprite pack)
- 라이선스: **CC0 Public Domain** — 상업 사용 자유, attribution 무의무 (그래도 LICENSE.md에 표시)
- 8-12종 sprite sheet 즉시 확보 가능 (walk cycle 4방향 + idle)
- 사용자 색상 hue-rotate로 가시 다양성 확장
- **추후 변경 가능 구조**: `lounge-presets.ts`에 캐릭터 enum + asset path 매핑. 자산만 교체하면 됨.

**맵: Kenney tileset + Tiled editor**
- 출처: <https://kenney.nl/assets/tag:tiles>
  - 후보: "Roguelike Modern City", "RPG Urban Pack", "Cafeteria Pack", "Office Interior Pack" 등
- 라이선스: **CC0**
- 작업: Tiled editor(<https://www.mapeditor.org/>, 오픈소스)로 5종 맵 조립 → PNG export
- 외곽선 충돌만 — Tiled의 collision layer는 Phase 2 이후

**작업량**
- 캐릭터: 다운로드 + sprite sheet 정리 + lounge-presets.ts 매핑 → **0.5일**
- 맵 5종: Tiled로 조립 (1맵당 2-4시간) → **2-3일**. 본인 직접 또는 디자이너 위임

**LICENSE.md 작성 규칙**
- 자산 파일별 출처 URL, 저작자, 라이선스(CC0), 변경 사항 명시
- repo root LICENSE와 별개로 `apps/web/public/lounge/LICENSE.md`에 분리

**캐릭터 추후 교체 시 호환성**
- enum 키(`char-01`, `char-02`...) 유지 → asset path만 교체
- 또는 enum 확장(`char-13`, `char-14`...) → 기존 사용자 영향 X
- 색상 hue-rotate 변수는 그대로

webhook 분기:
- 기존 `/api/v1/livekit/webhook/route.ts`에서 `class-{classId}-lounge` 룸은 자동 녹화 skip + AuditLog 별도 action key

## 6. 권한 매트릭스

```ts
// packages/shared/src/permissions/lounge-powers.ts
export function canUseLoungePowerTools(role: ClassRole | 'ADMIN'): boolean {
  return isManagementRole(role); // INSTRUCTOR | ASSISTANT | MANAGER | ADMIN
}
```

| 권한 | 입장 | 일반 view | 클릭 walk | 메가폰 | 조감 grid | zoom out | 영역 청취 | 타인 walk-to |
|---|---|---|---|---|---|---|---|---|
| STUDENT | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| ASSISTANT / MANAGER / INSTRUCTOR / ADMIN | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

UI: 권한자만 PowerToolBar 표시. API token grant 시 metadata에 `loungeRole` 포함, 클라이언트 가드도 metadata 기반.
"클릭 walk"는 캔버스 클릭/탭 시 해당 좌표까지 캐릭터가 걸어가는 기능으로 **모든 권한 동일**. "타인 walk-to"는 NearbyVideoPanel 전체 탭에서 다른 사용자 행을 클릭해 그 위치로 walk-to하는 기능 (권한자 전용).

## 7. 데이터 모델 변경

### Channel
- channel type 추가 X (라운지는 클래스 레벨 탭이라 채널 entity 아님)
- 다만 sidebar에 라운지 항목 표시할지는 별개 — **MVP는 클래스 레벨 탭만, sidebar 미노출**

### Class (Prisma)
```prisma
model Class {
  // ...
  loungeMapPreset  String  @default("garden")  // enum-like: garden|cafe|office|library|hub
  loungeMapCustom  String?                      // Phase 2: OCI URL (커스텀 업로드)
}
```

### User (Prisma)
```prisma
model User {
  // ...
  loungeCharacter  String  @default("char-01")  // preset id (char-01 ~ char-12)
  loungeColorHue   Int     @default(0)          // 0-360, CSS hue-rotate
}
```

### 새 테이블
- **없음** (위치 영속화 없음, 룸 휘발성)

### 위치 영속화 정책
- **위치 영속화 없음**. 라운지 입장 시 **랜덤 스폰** — 맵 안전 영역 안 임의 좌표 (외곽선 마진 50px)
- 사용자 화면 좌상단 또는 본인 캐릭터 위에 **현재 좌표 (x, y) floating 표시** (사용자가 위치 파악 용이)

### 클래스 설정 hub
- `lounge.enabled` boolean (클래스별 라운지 활성화 토글). default `true`?
  - 결정 필요 → MVP는 admin 전역 토글 `livekit.loungeEnabled` 단일 키만, 클래스별 토글은 v2
- `lounge.mapPreset` 드롭다운 (5종) — 강사/매니저 권한자가 변경 가능. default `garden`
- Phase 2: `lounge.mapCustom` 이미지 업로드 UI

## 8. UX 디테일

### 8.1 라운지 탭 진입 (LoungePanel — 미연결)
- 강의 탭과 같은 레이아웃
- 중앙: `Users` 또는 `Coffee` 아이콘 + "라운지" 제목
- "현재 N명 활동 중" 카운트 (LiveKit `getParticipants` REST 또는 webhook 기반)
- "라운지 입장" CTA 버튼 (오렌지)
- 강의 탭 connected면 비활성 + 안내 메시지 "강의 탭에서 먼저 나가주세요"

### 8.1.5 캐릭터 선택 (LoungeCharacterPicker — 최초 진입 시)
- 모달: 6-12종 sprite preview grid + 색상 슬라이더 (0-360°)
- 선택 후 "라운지 입장" 버튼 → REST PUT 저장 + LiveKit metadata 동기화
- 이후 라운지 내부 LoungeControlBar의 "캐릭터 변경" 버튼으로 재진입 가능

### 8.2 라운지 입장 후 (LoungeRoom — 풀 영역)
- **랜덤 스폰**: 맵 안전 영역(외곽 마진 50px) 안 임의 좌표
- **좌표 floating 표시**: 본인 캐릭터 머리 위 또는 화면 좌상단에 `(x, y)` 텍스트 (반투명 zinc-400)

```
┌──────────────────────────────────────────────────┬──────────────┐
│ (x: 420, y: 380)                                 │ [근접][전체]  │ ← Phase 2: 탭 분리
│                                                  │              │
│  - map 배경                                       │  나 (본인 cam)│
│  - 본인 캐릭터 (중앙 강조)                          │  ─────────── │
│  - 원격 캐릭터들 + 닉네임                          │  근접: 거리순 │
│  - 강사 메가폰 ON 시 본인 위에 메가폰 아이콘         │   6-8명 비디오│
│  - 말하는 중 캐릭터에 ring pulse                    │  전체: 입장자 │
│                                                  │   list (이름+ │
│                                                  │   상태배지)  │
├──────────────────────────────────────────────────┼──────────────┤
│ LoungeControlBar (마이크 / 카메라 / 나가기)         │  PowerTool   │
│                                                  │  (권한자만)   │
└──────────────────────────────────────────────────┴──────────────┘
```

- Phase 1: NearbyVideoPanel = 근접 탭 단일 (본인 카메라 최상단 + 거리순 6-8명 비디오)
- Phase 2: 상단에 `[근접][전체]` 탭 추가. 전체 탭은 라운지 전 사용자 list, 권한자가 클릭 시 텔레포트/영역 청취 진입점.

### 8.3 조감 grid 모드 ON
- LoungeViewport 자리에 7열 비디오 grid (강의 탭과 동일 컴포넌트 재사용 검토)
- 우측 NearbyVideoPanel 숨김 (중복)
- 다시 OFF 시 본인 위치 보존, 캐릭터 그 자리로 복귀

### 8.4 메가폰 ON (권한자)
- 본인 캐릭터 위에 메가폰 아이콘 표시 (강의 탭의 메가폰 UX와 일관)
- 위치 무관 전체 청취/발화 (서버: subscribe 임계값 무시, audio gain 풀)
- 학생 화면에서도 본인 위치에 메가폰 아이콘 노출되어 강사 발화임을 인지

### 8.5 viewport zoom out (권한자)
- Canvas transform scale 0.4 등. 미니맵 느낌
- 클릭/탭으로 클릭 walk 가능 (§8.7과 동일 — 모든 권한 동일)

### 8.6 영역 청취 (권한자)
- 캔버스에서 직사각형 drag → 그 안 사람들만 임시 subscribe
- 메가폰과 별개 (메가폰은 본인 발화 broadcast, 영역 청취는 본인 청취 영역 무시)
- 최대 12명 cap

### 8.7 클릭 walk — 모든 권한 동일

- 캔버스 클릭(또는 모바일 탭) 시 해당 위치까지 캐릭터가 350 px/sec 속도로 걸어간다.
- 키보드(WASD/방향키) 또는 D-pad 입력이 들어오면 walkTarget 즉시 cancel → 수동 조작으로 전환.
- 목표 지점 도달(4 px 이내) 시 snap 후 idle 상태 복귀.
- 모든 권한 동일 (STUDENT 포함). 권한자 전용 즉시 텔레포트 없음.
- `areaListenMode` 활성 중에는 클릭 walk 비활성 — 드래그 선택이 우선 (권한자 전용 모드이므로 학생은 영향 없음).
- 모바일 학생의 주요 이동 수단으로 활용됨 (D-pad 보조).
- AuditLog action: `LOUNGE_WALK_SELF` (캔버스 클릭), `LOUNGE_WALK_TO_USER` (NearbyVideoPanel 권한자 전용).

> NearbyVideoPanel 전체 탭의 타인 행 클릭 walk-to는 **권한자 전용** 유지 (spec §6 "타인 walk-to" 참조).

### 8.8 모바일
- 좌측 viewport 풀폭, 우측 NearbyVideoPanel은 하단 swipe-up sheet 또는 collapsed 상태
- touch drag으로 캐릭터 이동 (또는 화면 tap-to-move)
- 비디오 publish default OFF, 사용자 toggle로 ON

## 9. 트래픽/성능 가드레일

### 클래스 100명 단일 룸 (worst case)
| 항목 | 추정 | 가드 |
|---|---|---|
| 위치 packet | 99K relayed pps | broadcast rate 100ms 유지, 가능 시 150ms로 |
| 오디오 subscribe (selective) | client당 5-10 streams × 32 kbps | OK |
| 비디오 subscribe (근접) | client당 6-8 × 500 kbps = 3-4 Mbps | OK |
| 비디오 grid (권한자 조감) | client당 100 × 100 kbps lowest = 10 Mbps | 권한자 한정 OK |
| SFU CPU (16 OCPU) | 100% publisher + selective sub | 80% 이하 유지 목표 |

### 동시 10개 active 라운지 (2026-05-13 scale 갱신)
- 50~100명 × 10클래스 = 500~1000명 동시 — PROJECT_CONTEXT.md §2.2 갱신 반영
- 추정 egress: 약 3~4.5 Gbps, 16 OCPU 60~80% 사용 예상
- 부하 테스트 100명 SFU CPU ~2% (2026-05-13 시나리오 E 측정) → 단일 노드 1000명 capacity는 SFU 측 여유. 다만 DataChannel packet rate (1000명 worst case ~10M pps)·네트워크 packet rate 한도는 실측 필요.
- 다음 단계: 500명·1000명 부하 테스트 시나리오 추가 + 단일 노드 한계 도달 시 multi-node 구성 검토

### 모니터링
- 기존 LiveKit prometheus exporter (port 6789) 활용
- Grafana 대시보드: room participant count, audio/video relay bps, CPU, memory
- 알람: room participant > 80, SFU CPU > 75%

## 10. 에러/엣지 케이스

| 케이스 | 처리 |
|---|---|
| 강의 탭 연결 중 라운지 입장 시도 | toast "강의 탭에서 먼저 나가주세요", 입장 차단 |
| 라운지 100명 초과 (livekit.maxParticipants) | LiveKit token endpoint 거부, toast 안내 |
| iOS Safari (PannerNode 무효) | GainNode fallback 자동 감지 |
| 모바일 화면 가로/세로 전환 | canvas resize 핸들링 |
| 새로고침/재입장 | default 위치 스폰 (영속화 없음) |
| 강사가 강의 탭 진행 중 라운지 동시 운영 | 정책상 불가 — 한 사용자가 한 번에 한 룸 |
| 권한자가 메가폰/영역 청취 둘 다 ON | 상단 안내 배너 "조별 활동 모드 일시 중단됨" |
| LiveKit DataChannel 끊김 | 위치 freeze, reconnect 시 100ms 안에 자동 복구 |
| 강사가 leave | 라운지 자체는 그대로 유지, 학생들 spatial 계속. 메가폰/조감 등은 해제 |
| 모든 사용자 leave | LiveKit `empty_timeout: 30` 적용되어 30초 후 룸 자동 종료 |

## 11. 단계적 도입

### Phase 1 — MVP (필수)
- 라운지 탭 추가, 단일 spatial 룸
- 위치 broadcast (DataChannel)
- spatial audio (selective subscribe + PannerNode/GainNode)
- 근접 비디오 6-8명 우측 패널
- 상호 배타 가드 (강의 ↔ 라운지)
- 학생 일반 view + 권한자 PowerToolBar (메가폰 + 조감 grid)
- 모바일 touch drag
- **맵 프리셋 5종 + 강사/매니저가 클래스 설정에서 선택**
- **캐릭터 프리셋 6-12종 + 색상 hue-rotate**
- **랜덤 스폰 + 본인 좌표 floating 표시**

### Phase 2 — 권한자 도구 확장 + UX 보강
- viewport zoom out
- 영역 청취 (drag로 영역 선택)
- 텔레포트 (클릭 이동)
- 맵 커스텀 이미지 업로드 (OCI Object Storage)
- **전체 라운지 입장자 목록 사이드바** — 우측 NearbyVideoPanel 상단에 "근접 / 전체" 탭 분리.
  - 근접 탭: 기존 거리순 6-8명 비디오 + 본인 카메라 최상단 고정 (Phase 1 완성분)
  - 전체 탭: 현재 라운지에 입장한 모든 사용자 list. 각 행 = 캐릭터 작은 sprite + 닉네임 + 상태 배지(말하는 중·메가폰·카메라 ON/OFF). 거리·EarshotRadius 무관.
  - 권한자: 전체 탭의 행 클릭 시 텔레포트(본인 좌표를 그 사용자 좌표로 set) 또는 영역 청취 대상 선택 등 후속 액션 진입점으로 활용 가능

### Phase 3 — 향후 (별도 spec)
- 캐릭터 풀 커스터마이즈 (avatar maker — 모자/옷/표정 파츠)
- 위치 영속화 (마지막 위치 복원)
- 룸 여러 개 / Zone 배치
- 게임 요소 (BoomBox, 미니 인터랙션)

## 12. 의존성

### 새 npm 의존성
- **없음** (PixiJS 미사용. Canvas 2D 직접 사용)
- 기존 `livekit-client`, `@livekit/components-react` 그대로

### 기존 코드 변경
- `apps/web/src/components/layout/TabBar.tsx` — `TabId` 확장
- `apps/web/src/components/layout/AppShell.tsx` — `LoungePanel` 분기
- `apps/web/src/app/api/v1/livekit/webhook/route.ts` — 라운지 룸 녹화 skip
- `apps/web/src/lib/livekit-room.ts` (있다면) — 룸명 컨벤션 헬퍼
- `apps/admin/src/app/.../classes/[classId]/...` — 클래스 설정 hub에 "라운지 맵" 드롭다운 추가
- 사용자 프로필 (마이페이지) — 캐릭터/색상 선택 노출 (선택)

### Prisma migration
- 1개 신규: `add_lounge_profile_and_map`
  - Class: `loungeMapPreset` (default "garden"), `loungeMapCustom` (nullable)
  - User: `loungeCharacter` (default "char-01"), `loungeColorHue` (default 0)

## 13. 결정 사항 (모두 확정)

1. ✅ **라운지 탭 노출**: **항상 표시**. admin 전역 토글은 v2
2. ✅ **default 위치**: **랜덤 스폰** (맵 안전 영역 안 임의 좌표)
3. ✅ **캐릭터 크기/이동 속도**: sprite 32×32, 350 px/sec
4. ✅ **NearbyVideoPanel cap**: **데스크톱 8명, 모바일 4명**
5. ✅ **조감 grid 토글**: **본인 한정** (강사가 켜도 다른 사람 화면엔 영향 X)
6. ✅ **메가폰+영역청취 동시 ON 배너 문구**: **"강사 모드 활성 — spatial 청취 일시 중단"**
7. ✅ **lounge token API metadata**: 최소 `{ loungeRole: 'student'|'assistant'|'manager'|'instructor'|'admin', loungeCharacter, loungeColorHue }`
8. ✅ **맵 프리셋 5종**: Kenney CC0 tileset + Tiled editor 조립
9. ✅ **캐릭터 프리셋 8-12종**: Kenney CC0 sprite (추후 교체 가능 enum 구조)
10. ✅ **좌표 floating 표시**: **화면 좌상단 고정** `(x: ###, y: ###)` 반투명 zinc-400
11. ✅ **캐릭터 metadata 전파**: **LiveKit `participant.metadata`** (변경 빈도 낮음, 정적). 변경 시 `localParticipant.setMetadata()` 호출 + 모든 참가자 자동 broadcast
12. ⏳ **Kenney 자산 정확 선정**: 구현 직전 디자인 검토 (Phase 1 시작 시점에 sprite pack과 tileset pack 후보 3개씩 비교 후 1개씩 선택)

## 14. 다음 단계

1. 본 spec 검토 → 수정 사항 반영 → 확정
2. `superpowers:writing-plans`로 implementation plan 작성
3. `superpowers:subagent-driven-development`로 task-by-task 구현 (멀티 PR)
4. PoC 단계: 단일 클래스 30명 스트레스 테스트
5. 본 도입: 50–100명 검증 → 운영 활성화
