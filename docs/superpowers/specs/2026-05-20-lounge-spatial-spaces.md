# Lounge Spatial Spaces — Tiled 기반 맵·콜리전·비밀방

> 작성일: 2026-05-20 / 작성: 자율 에이전트 (재헌 검토 대기)
> 선행 spec: `docs/superpowers/specs/2026-05-12-lounge-spatial-audio-design.md`
> 선행 plan: `docs/superpowers/plans/2026-05-12-lounge-phase-1a-core.md`

## 1. 목표

기존 라운지(Phase 1 — 단일 맵 5종 프리셋 + 거리 기반 spatial audio)를
**zep / Gather 수준의 공간 개념**으로 확장한다:

1. **맵 커스터마이즈** — Tiled Map Editor (`mapeditor.org`, MIT 라이선스)로 강사·매니저가 맵 제작 → 웹에 업로드
2. **콜리전** — 벽·울타리·가구 등 이동 불가 영역을 Tiled의 polygon으로 정의
3. **Zone (비밀방 포함)** — Tiled object layer에 영역 정의, 격리 등급별 audio/video 분리
   - `medium`: 단일 LiveKit 룸 내 구독 정책으로 논리적 격리
   - `strict`: 별도 LiveKit 룸으로 escalate (SFU 강제 격리)

**왜 Tiled인가**: 자체 웹 에디터 구현(4~5주 + 영구 유지보수) 대비, Tiled는 10년+ 게임 업계 표준이며 layer/tile/polygon/custom property를 다 갖춤. 우리는 **파서·검증·렌더링·런타임**만 제대로 만들면 된다.

**핵심 위험과 대응**: Tiled는 범용 도구라 산출물 형태가 자유로움. 우리 시스템에 동작하려면 **엄격한 contract(레이어 이름 + custom property 스키마)**가 필수. 본 spec의 §4 전체가 이 contract에 집중한다.

## 2. 범위

### 포함

- **Tiled 업로드 파이프라인**
  - 강사·매니저·관리자가 클래스 설정에서 `.tmj`(Tiled JSON) 업로드
  - 서버 측 schema 검증 → 통과 시 발행 / 실패 시 친화적 에러 메시지
  - 발행 전 draft 슬롯 1개 + 발행 버전 + 직전 발행 1개(롤백용)
- **Tiled 호환 렌더링**
  - 기존 Canvas 2D 렌더러를 Tiled tile-layer/object-layer 인식하도록 확장
  - tileset 이미지 sub-rect 블릿
  - object layer는 zone/walkable/spawn/portal로 의미 분기
- **콜리전 (Tiled polygon 기반)**
  - object layer `walkable` 또는 `blocked` 다각형으로 정의
  - 클라 tryMove에서 point-in-polygon 검증
- **Zone 시스템**
  - object layer `zones` — 각 polygon/rectangle object에 custom property `name`, `isolation` 부여
  - `loose` / `medium` / `strict` 3등급
  - 진입/이탈 이벤트, 서버 권위 occupancy
- **에셋 라이브러리 (Tiled tileset)**
  - 시스템 기본: Kenney CC0 큐레이션 팩 1~2종을 **Tiled-ready 번들**로 제공
    - `.tsx`(tileset 정의) + `.png`(이미지) + 사용 예시 `.tmj`
    - 다운로드 → Tiled에서 import → 맵 제작 → upload
  - 클래스 단위 커스텀 tileset 업로드 (관리자 승인)
  - 커스텀 업로드 시: 서버가 `.tsx` 또는 embedded tileset의 `image` 속성을 **OCI Object Storage URL로 재작성**해서 저장
- **권한**
  - 맵·zone 업로드: 관리자 + 클래스의 강사·매니저
  - tileset 업로드: 관리자만 (라이선스·검수)
- **스타터 키트**
  - 기본 5개 템플릿 `.tmj`(garden / cafe / office / library / hub) — 기존 프리셋과 동등 결과
  - "Quick start" 문서: Tiled 설치 → 템플릿 열기 → 수정 → upload
  - Phase 1 시점에는 Node `fs.readFileSync`로 서버 측에서만 로드(backfill / 검증용). 클라이언트 번들 포함은 Phase 3 렌더러에서 별도 처리(API 경유 fetch 또는 webpack rule 추가)

### 제외 (후속 phase)

- 웹 내장 에디터 (Tiled로 대체)
- 학생의 맵 제작 권한
- 맵 내 게임 요소 (NPC, 미니게임)
- 멀티 클래스 공유 맵 마켓플레이스
- 모바일 편집
- 캐릭터 자체 에디터

### 영구 제외

- 3D 공간
- VR/AR
- Tiled의 모든 기능 100% 지원 (필요한 부분만 — §4.2 contract 참조)

## 3. 사용자 시나리오

### S1. 강사 — 카페·회의실 맵 제작

1. 클래스 설정 → 라운지 → "맵 가져오기" → "스타터 다운로드" 클릭 → cafe 템플릿 `.zip` 다운로드 (tileset + .tmj)
2. Tiled 실행 → `cafe-starter.tmj` 열기
3. 카페 자리 추가 (테이블·의자 타일 배치), 벽 그리기 (object layer `blocked`에 polygon 추가)
4. 회의실 만들기:
   - object layer `zones`에 사각형 추가
   - 우클릭 → properties → `name: "회의실 A"`, `isolation: "medium"`
5. 저장 → 클래스 설정 화면 "업로드" 클릭 → `.tmj` 선택
6. 서버 검증 통과 → 발행. 학생 라운지 즉시 반영
7. 검증 실패 시: "layer 'spawn'에 spawn point 객체 없음" 같은 친화적 에러 표시

### S2. 학생 — zone 진입

1. 라운지 입장. 카페 자리 zone(`isolation: medium`)에 들어감 → 카페 zone 사람들과만 audio
2. 회의실 zone 옆 지나도 audio 차단됨 (zone 외부)
3. 임원실 zone(strict) 입구 클릭 → "비밀방에 입장하시겠습니까?" prompt
4. 확인 → 별도 LiveKit 룸으로 전환, 임원실 안 사람과만 통신
5. 외부 라운지에서는 "임원실에 N명" 표시만 보임 (위치·표정·발화 모두 비공개)

### S3. 관리자 — 커스텀 tileset 등록

1. `/admin/lounge-assets` → "tileset 업로드"
2. `.tsx` + `.png` zip 업로드, 라이선스(CC0/Commercial/Custom) + 출처 필수 입력
3. 서버 검증: 이미지 포맷, tile 크기 일관성, `.tsx`의 `image` 속성 경로 정상
4. 승인 → 시스템 라이브러리에 추가, 강사가 다운로드해서 Tiled에서 사용 가능

## 4. Tiled Contract — 우리 시스템에서 동작하기 위한 규약

본 spec의 핵심. Tiled 산출물이 무한히 자유롭기에, 우리는 다음 contract만 인정한다.

### 4.1 지원 Tiled 기능

| 기능 | 지원 | 비고 |
|---|---|---|
| Tiled JSON `.tmj` | ✅ | 메인 입력 포맷 |
| Tiled XML `.tmx` | ❌ | JSON만 인정 (Tiled 1.9+ "Export As JSON") |
| Tile layer | ✅ | 이름 규약 §4.3 |
| Object layer (objectgroup) | ✅ | 이름 규약 §4.3 |
| Image layer | ❌ | 사용 금지 (성능·검증 어려움) |
| Group layer | ✅ | 1단계 중첩까지 |
| Infinite map | ❌ | 고정 크기만 |
| External tileset (`.tsx`) | ✅ | 권장. 우리 시스템 tileset 참조 시 필수 |
| Embedded tileset | ✅ | 단일 클래스 전용일 때 |
| Tile collision (per-tile polygon) | ⚠️ | Phase 2 (초기 미지원, blocked layer만) |
| Animated tile | ⚠️ | Phase 2 |
| Custom properties | ✅ | zone/spawn/portal 메타데이터 핵심 |
| Tiled version | ✅ | 1.10 이상 필수 (서버 검증) |

### 4.2 맵 크기·성능 제약

- 최대 맵 크기: 256 × 256 타일
- 타일 크기: 16/32/64 px 중 택1 (혼합 불가)
- 최대 layer 수: 16
- 최대 object 수: 500
- `.tmj` 파일 크기: 5 MB 이하
- tileset 이미지: 4096 × 4096 px 이하, 8 MB 이하

### 4.3 레이어 이름 규약 (필수)

| 레이어 이름 | 타입 | 필수 | 용도 |
|---|---|---|---|
| `background` | tilelayer | ⭕ | 바닥. 가장 아래 그려짐 |
| `floor_decoration` | tilelayer | ⬜ | 바닥 위 장식 (러그·타일 패턴) |
| `objects` | tilelayer | ⬜ | 가구·소품 (캐릭터보다 아래 그려짐) |
| `overhead` | tilelayer | ⬜ | 캐릭터 위에 그려짐 (조명·천장 등) |
| `blocked` | objectgroup | ⭕ | 다각형 → 이동 불가 영역 (콜리전) |
| `walkable_override` | objectgroup | ⬜ | `blocked` 안에서도 통행 허용할 영역 (문 등) |
| `zones` | objectgroup | ⬜ | zone 다각형 — §4.4 |
| `spawn` | objectgroup | ⭕ | point object 1개 이상 — 입장 시 random 선택 |
| `portals` | objectgroup | ⬜ | 텔레포트 — Phase 2 |

위 이름과 다르면 서버 검증에서 reject. 추가 레이어는 무시(rendering 안 함, 경고만).

### 4.4 Zone custom property 스키마

`zones` objectgroup 안 각 object(rectangle/polygon)에 다음 properties 필수/선택:

| Property | Type | 필수 | 값 |
|---|---|---|---|
| `name` | string | ⭕ | UI 표시명. 클래스 내 unique |
| `isolation` | string | ⭕ | `"loose"` / `"medium"` / `"strict"` |
| `max_capacity` | int | ⬜ | null = 무제한 |
| `color` | color | ⬜ | UI 색상 (RGB) |
| `description` | string | ⬜ | hover tooltip |

검증 시 unknown property는 무시(경고만), 필수 누락은 reject.

### 4.5 Tileset 참조 처리

Tiled에서 tileset은 external(`.tsx`) 또는 embedded.

**External tileset** (권장):
- 우리 시스템 기본 tileset (Kenney 등): `.tsx`의 `image` 속성이 `kenney-rpg-urban/spritesheet.png` 같은 상대 경로
- 업로드 시 서버가 시스템 라이브러리에 해당 tileset이 등록되어 있는지 lookup
- 등록되어 있으면 OCI URL로 자동 매핑
- 없으면 reject ("등록되지 않은 tileset: X. 관리자에게 문의")

**Embedded tileset**:
- `.tmj` 안에 `image` base64 또는 URL 포함
- 업로드 시 서버가 이미지 추출 → OCI 업로드 → URL 재작성 후 저장
- 라이선스 메타데이터 prompt (강사가 입력)

**Tileset 다운로드 워크플로** (강사 입장):
1. 클래스 설정 → "스타터 키트 다운로드" → `.zip` (tileset .tsx + .png + 예시 .tmj)
2. 압축 해제 → Tiled에서 `.tmj` 열기 (tileset 자동 로드됨)
3. 편집 후 `.tmj`만 export → 업로드 (tileset은 시스템에 이미 있으니 다시 안 올림)

### 4.6 검증 파이프라인

업로드 시 서버 검증 순서:

1. **파일 검사**: 확장자 `.tmj`, 크기 < 5MB, JSON parse 가능
2. **Tiled 버전**: `tiledversion >= 1.10`
3. **맵 메타**: width/height ≤ 256, orientation = "orthogonal", infinite = false
4. **레이어 검사**: §4.3 필수 레이어 존재, 미지원 레이어 부재
5. **Tileset 검사**: 모든 `tilesets[*]` lookup 가능 (시스템 또는 embedded with license)
6. **Tile 참조 검사**: 모든 tile gid가 tileset 범위 내
7. **Zone 검사**: §4.4 스키마, 이름 unique, polygon vertex 좌표 정상
8. **Spawn 검사**: 최소 1개 point object
9. **Polygon 검사**: 모든 polygon 비-자기교차, vertex ≤ 50개/polygon

각 단계 실패 시 구체적 에러 메시지(레이어명·object id·필드명 포함) 반환.

검증기 위치: `apps/web/src/features/lounge-map/lib/tiled-validator.ts`
검증기 단위 테스트: 각 reject 사유별 fixture .tmj 포함

## 5. 아키텍처

### 5.1 데이터 모델 (Prisma)

```prisma
// prisma/schema.prisma (레포 컨벤션: snake_case @map + @@map)

model LoungeMap {
  id            String    @id @default(cuid())
  classId       String    @unique @map("class_id")
  class         Class     @relation(fields: [classId], references: [id], onDelete: Cascade)
  name          String    @default("라운지") @db.VarChar(64)

  // Tiled JSON 원본 (서버에서 URL 재작성 등 normalize 후 저장)
  publishedTmj  Json?     @map("published_tmj")
  publishedAt   DateTime? @map("published_at")
  publishedBy   String?   @map("published_by") @db.VarChar(64)
  draftTmj      Json?     @map("draft_tmj")
  draftAt       DateTime? @map("draft_at")

  // 파생 데이터 (검증·렌더 최적화용 cache)
  zones         LoungeZone[]
  versions      LoungeMapVersion[]
  derivedMeta   Json?     @map("derived_meta") // {width, height, tileSize, spawnPoints, tilesets}

  createdAt     DateTime  @default(now()) @map("created_at")
  updatedAt     DateTime  @updatedAt @map("updated_at")

  @@map("lounge_maps")
}

model LoungeZone {
  // Tiled object → 검증 후 우리 DB에도 분리 저장 (zone occupancy·escalation 조회 빠르게)
  id            String    @id @default(cuid())
  mapId         String    @map("map_id")
  map           LoungeMap @relation(fields: [mapId], references: [id], onDelete: Cascade)
  tiledObjectId Int       @map("tiled_object_id")
  name          String    @db.VarChar(64)
  polygon       Json      // 절대 좌표 [{x,y},...]
  isolation     String    @db.VarChar(8)  // "loose" | "medium" | "strict"
  livekitRoom   String?   @map("livekit_room") @db.VarChar(128)
  maxCapacity   Int?      @map("max_capacity")
  metadata      Json?

  @@unique([mapId, name])
  @@index([mapId])
  @@map("lounge_zones")
}

model LoungeTileset {
  // 시스템 기본 + 클래스 커스텀 tileset
  id            String    @id @default(cuid())
  scope         String    @db.VarChar(8)  // "system" | "class"
  classId       String?   @map("class_id") @db.VarChar(64)
  name          String    @db.VarChar(64) // .tsx의 name 속성과 매칭
  imageUrl      String    @map("image_url") @db.VarChar(512)
  tsxUrl        String?   @map("tsx_url") @db.VarChar(512)
  tileWidth     Int       @map("tile_width")
  tileHeight    Int       @map("tile_height")
  columns       Int
  tileCount     Int       @map("tile_count")
  license       String    @db.VarChar(16) // "CC0" | "Commercial" | "Custom"
  source        String?   @db.VarChar(255)
  approvedBy    String?   @map("approved_by") @db.VarChar(64)
  approvedAt    DateTime? @map("approved_at")
  createdAt     DateTime  @default(now()) @map("created_at")

  @@unique([scope, name])
  @@index([scope, classId])
  @@map("lounge_tilesets")
}

model LoungeMapVersion {
  id            String    @id @default(cuid())
  mapId         String    @map("map_id")
  map           LoungeMap @relation(fields: [mapId], references: [id], onDelete: Cascade)
  snapshot      Json      // 발행 시점 publishedTmj 전체
  publishedBy   String    @map("published_by") @db.VarChar(64)
  publishedAt   DateTime  @default(now()) @map("published_at")

  @@index([mapId, publishedAt])
  @@map("lounge_map_versions")
}
```

> **Phase 1 범위 메모**: 위 모델은 `classId @unique` — 클래스당 LoungeMap 1개. "sub-맵"은 별도 row가 아니라 strict zone이 자체 LiveKit 룸으로 escalate되는 형태로 구현(§5.2). Phase 7 직전 멀티-맵 필요성 재검토.

기존 `Class.loungeMapPreset`, `Class.loungeMapCustom`은 deprecated 후 점진 제거 (§7 마이그레이션).

### 5.2 격리 메커니즘

#### Medium zone — 논리적 격리 (단일 LiveKit 룸)

- 서버 권위: 클라이언트가 position broadcast (DataChannel) → Edge 서버 lounge socket 핸들러가 zone polygon 검사 → Redis `lounge:zone:{classId}:{zoneId}` Set 업데이트
- 변경 발생 시 `zone-occupancy` 메시지 Socket.io broadcast: `{userId, zoneId | null}`
- 클라 SpatialAudioController 확장:
  - 같은 zone 사람: 기존 거리 기반 구독
  - 다른 zone 사람: `setSubscribed(false)` 강제, audio·video 차단
  - zone 없는 영역(공용 라운지): 기존 거리 기반
- **신뢰 모델**: 클라 우회 시 audio 도청 가능성 있음. UI에 "체감 격리" 명시. 진정한 비밀은 strict 사용 권장

#### Strict zone — 별도 LiveKit 룸

- 진입 시: 클라가 `/api/v1/classes/{classId}/zones/{zoneId}/enter` POST
- 서버:
  1. zone 검증 (isolation=strict, capacity 여유)
  2. 새 AccessToken 발급 (room=`class-{classId}-zone-{zoneId}`)
  3. 응답 반환
- 클라: 기존 라운지 룸 disconnect → 새 룸 connect
- 라운지 룸 측에는 metadata `inZone: zoneId` broadcast → 외부 사용자에게는 "임원실에 N명" floating 마커만
- 이탈 시 역순. 위치는 zone 입구로 복원

#### 강의 탭과의 상호 배타

기존 spec 4.x 정책 유지: 강의 탭 join 시 라운지·zone 룸 자동 leave. 반대도 동일.

### 5.3 렌더링 파이프라인

`apps/web/src/features/lounge/components/LoungeViewport.tsx` 확장:

1. **로드**: GET `/api/v1/classes/{classId}/lounge-map` → publishedTmj + derivedMeta + tilesets 목록
2. **Tileset preload**: 모든 tilesets의 imageUrl을 `Image()` 객체로 preload (Promise.all)
3. **레이어 순회**: tmj의 `layers` 배열 순회
   - tilelayer: `data` 배열 순회, gid → tileset 매핑 → sub-rect 블릿
   - objectgroup `objects`: tile object는 위와 동일, 그 외(zone/blocked/spawn)는 hit-test용으로만 보유, 렌더는 skip (debug overlay에서만)
4. **레이어 그리기 순서**: background → floor_decoration → objects → 캐릭터 → overhead
5. **debug overlay** (관리자 모드): zones·blocked·walkable_override polygon을 반투명 색상으로 표시

성능 최적화:
- offscreen canvas로 static 레이어 pre-render → 매 프레임 단순 blit
- 캐릭터 frame만 매 프레임 다시 그림
- 카메라(viewport) 밖 타일은 skip

### 5.4 런타임 콜리전

`apps/web/src/features/lounge/lib/geometry.ts` 확장:

```ts
type Polygon = { x: number; y: number }[];
type MapColliders = { blocked: Polygon[]; walkableOverride: Polygon[] };

export function pointInPolygon(p: Point, poly: Polygon): boolean;
export function isWalkable(p: Point, colliders: MapColliders, mapBounds: WalkableBounds): boolean;
export function findContainingZone(p: Point, zones: Zone[]): Zone | null;
export function tryMove(from: Point, to: Point, colliders, mapBounds): Point;
```

규칙:
- `to`가 `mapBounds` 밖 → reject
- `to`가 `blocked` 안 + `walkable_override` 밖 → reject
- 그 외 → allow

매 이동 tick(100ms) 클라이언트에서 호출. 서버는 zone 진입/이탈 결과만 받아 권위 확정.

### 5.5 컴포넌트 구성

```
apps/web/src/features/lounge-map/
├── components/
│   ├── MapUploader.tsx           # .tmj 업로드 + 진행률 + 에러 표시
│   ├── MapPreviewModal.tsx       # 발행 전 미리보기
│   ├── PublishHistory.tsx        # 버전 목록 + 롤백
│   ├── StarterKitDownload.tsx    # 스타터 .zip 다운로드 버튼
│   └── ZoneOverlay.tsx           # debug 오버레이 (라운지에서 토글)
├── hooks/
│   ├── useUploadMap.ts
│   └── usePublishHistory.ts
├── lib/
│   ├── tiled-validator.ts        # §4.6 검증 파이프라인
│   ├── tiled-normalizer.ts       # tileset URL 재작성 등 정규화
│   ├── tiled-renderer.ts         # tmj → Canvas draw 로직
│   └── tiled-types.ts            # Tiled JSON 타입 정의
└── api/
    └── (Next.js route handlers — §5.6)
```

라운지 본체 컴포넌트(`features/lounge/`)는 렌더링·콜리전·zone 부분만 위 모듈 import해서 사용.

### 5.6 API 엔드포인트

| Method | Path | 권한 | 용도 |
|---|---|---|---|
| GET | `/api/v1/classes/{classId}/lounge-map` | 멤버 | 발행본 + derived meta |
| POST | `/api/v1/classes/{classId}/lounge-map/upload` | 강사+ | .tmj 업로드 → draft |
| POST | `/api/v1/classes/{classId}/lounge-map/publish` | 강사+ | draft → published |
| POST | `/api/v1/classes/{classId}/lounge-map/rollback` | 관리자 | 직전 버전 복원 |
| GET | `/api/v1/classes/{classId}/lounge-map/starter-kit/{template}` | 강사+ | 스타터 .zip 다운로드 (signed URL) |
| GET | `/api/v1/lounge-tilesets` | 멤버 | 사용 가능 tileset 목록 |
| POST | `/api/v1/lounge-tilesets` | 관리자 | tileset 업로드 (.tsx + .png) |
| POST | `/api/v1/classes/{classId}/zones/{zoneId}/enter` | 멤버 | strict zone 진입 토큰 |
| POST | `/api/v1/classes/{classId}/zones/{zoneId}/leave` | 멤버 | strict zone 이탈 |

## 6. 비기능 요건

- **성능**: 맵 fetch < 500ms (gzip 후 < 1MB), tileset preload 병렬, 첫 렌더 < 1.5초
- **콜리전**: tryMove < 5ms (polygon 50개 기준), quadtree 최적화는 polygon 100+ 시점에 도입
- **strict zone 전환**: leave→join < 2초
- **검증 처리**: 업로드 5MB tmj 검증 < 1초
- **보안**: 업로드 파일 MIME 검사, JSON depth 제한, 클래스 멤버 외 발행본 접근 차단
- **모바일**: 라운지·zone 이동 OK. 맵 업로드는 데스크탑 redirect

## 7. 마이그레이션 전략

Phase A → E, 각 단계는 별도 PR. A~C는 사용자 영향 zero (기능 동일).

| Phase | 내용 |
|---|---|
| A | Prisma migration: LoungeMap/Zone/Tileset/MapVersion 신규. 기존 컬럼 유지 |
| B | 변환 스크립트: 기존 5개 프리셋 → 5개 스타터 `.tmj` 작성 (게임 디자이너·아티스트 1인 1주, 또는 PNG 배경만 갖는 간소화 버전) + 모든 클래스에 default LoungeMap row 생성 |
| C | 학생 렌더러 신규 데이터 대응 (`derivedMeta`/`publishedTmj` 기준). UI 변화 없음 |
| D | 강사 업로드 + 발행 UI 출시. zone medium 격리 활성 |
| E | strict zone 활성. tileset 업로드 UI. `Class.loungeMapPreset`/`loungeMapCustom` drop |

## 8. 작업 단계 (구현 phase)

전체 추정: **5~8주** (1인 풀타임)

| # | 내용 | 추정 |
|---|---|---|
| 1 | Prisma 모델 + 마이그레이션 + 5개 스타터 .tmj 작성 | 1주 |
| 2 | Tiled validator + normalizer (§4.6 + §4.5) + 단위 테스트 | 1주 |
| 3 | Tiled renderer (Canvas) — 학생 라운지에 적용, 기존 5프리셋과 동일 결과 | 1주 |
| 4 | 콜리전 (polygon walkable/blocked) + 클라 tryMove | 0.5주 |
| 5 | Zone 시스템 — medium 격리 (서버 occupancy + 클라 구독 정책) | 1~1.5주 |
| 6 | 업로드 UI + 발행 + 버전 히스토리 + 스타터 키트 다운로드 | 1주 |
| 7 | Strict zone — 별도 LiveKit 룸 + 전환 UX | 0.5~1주 |
| 8 | Tileset 관리 (관리자 업로드·승인·라이선스) | 0.5주 |

## 9. 의존성·전제

- LiveKit AccessToken 발급 로직 재사용 (강의·라운지·strict zone 공용)
- OCI Object Storage 버킷 `lounge-assets/` (Terraform 추가) — tileset 이미지, 스타터 키트 zip 저장. **Phase 6/8 진입 전 준비**. Phase 1~5는 `public/lounge/world/*.png` 기존 자산 그대로 사용.
- Redis: zone occupancy key namespace `lounge:zone:*` (Phase 5 진입 시)
- 기존 강의 ↔ 라운지 상호 배타 정책 유지, strict zone에도 동일 적용
- Tiled 1.10+ 사용자 안내 (스타터 키트 README에 명시)
- 스타터 키트 `.zip` 생성 메커니즘은 Phase 6 spec에서 결정 (빌드타임 정적 vs 런타임 동적 archive)

## 10. 리스크

| 리스크 | 영향 | 대응 |
|---|---|---|
| Tiled 학습 곡선 — 비기술 강사 접근성 | 활용도 저하 | 스타터 키트 5종 + 한국어 quick start 영상 1편 + "고급 사용자용" UI 카피로 기대치 조정. 일반 강사는 프리셋 그대로 사용 |
| .tmj 포맷 호환 — Tiled 버전 업그레이드 시 깨짐 | 강사 혼란 | 검증기에서 tiledversion 명시 체크, breaking change 발생 시 자동 마이그레이션 또는 명시 안내 |
| Medium 격리 = 클라 우회 가능 | 비밀 누설 | UI 표시 + 진정 비밀은 strict 사용 권장 |
| Strict 룸 escalation 부하 | SFU CPU | room.empty_timeout 30초, 동시 strict zone 모니터링 |
| Tileset 라이선스 분쟁 | 법무 | 업로드 시 라이선스 필수, 관리자 승인 게이트, source 기록 |
| 악성 .tmj (큰 polygon, 깊은 JSON) | DoS | 5MB 제한, polygon vertex ≤ 50, layer ≤ 16, JSON depth ≤ 8 |
| 클래스간 tileset 공유 — 라이선스 범위 | 분쟁 | system tileset만 전 클래스 공유, 클래스 custom은 해당 클래스에 한정 |

## 11. 검증 기준

- 5개 프리셋 → 5개 스타터 `.tmj`로 변환 후, 학생 화면 시각 차이 거의 없음 (px-level diff < 10%)
- 강사가 Tiled에서 스타터 다운로드 → zone 추가 → 업로드 → 발행 → 학생 라운지 반영까지 end-to-end < 5분 (숙련자 기준)
- 검증기: 의도적으로 망가진 .tmj 20개 fixture → 모두 친화적 에러 메시지
- 검증기: 정상 스타터 5개 → 모두 통과
- Medium zone 진입 시 외부 사람 audio 즉시 차단 (< 500ms)
- Strict zone 진입 leave→join < 2초
- 100명 라운지 + zone 20개 medium 운영 시 SFU CPU < 70%
- 콜리전 polygon 50개 + 100명 동접 환경 클라 60fps 유지

## 12. 후속 spec 후보

- 캐릭터 에디터 (avatar maker)
- Tile collision (per-tile polygon) — 가구 단위 정밀 콜리전
- 포털·텔레포트 (object layer `portals`)
- 애니메이션 타일
- 학생 권한 sandbox 맵
- 맵 템플릿 마켓플레이스 (클래스간 공유)
- NPC·인터랙티브 오브젝트

## 13. 참고

- 기존 라운지 spec: `docs/superpowers/specs/2026-05-12-lounge-spatial-audio-design.md`
- 기존 라운지 구현: `apps/web/src/features/lounge/`
- Tiled Map Editor: `mapeditor.org` (MIT 라이선스)
- Tiled JSON 포맷 문서: `doc.mapeditor.org/en/stable/reference/json-map-format/`
- Kenney CC0 에셋: `kenney.nl/assets`
- LimeZU 픽셀아트 (유료 옵션): `limezu.itch.io`
- zep 벤치마크: `zep.us`
