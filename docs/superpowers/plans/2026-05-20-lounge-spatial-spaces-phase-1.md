# Lounge Spatial Spaces — Phase 1: Tiled 데이터 모델 + 스타터 키트

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tiled 호환 데이터 모델(LoungeMap / LoungeZone / LoungeTileset / LoungeMapVersion)을 Prisma에 도입하고, 기존 5개 라운지 프리셋(`garden/cafe/office/library/hub`)을 Tiled `.tmj` 스타터로 변환해 모든 클래스에 백필한다. 사용자 영향은 zero — 학생 화면은 그대로(기존 렌더러 유지), DB에만 새 데이터가 깔린다.

**Architecture:** Postgres LoungeMap row 1개/클래스, Tiled JSON 원본을 `publishedTmj` Json 컬럼에 보관. 5개 시스템 LoungeTileset 행 = 기존 preset PNG를 "1 타일 = 3200×3200 px" tileset으로 표현. 백필 스크립트는 모든 Class를 순회해 `loungeMapPreset` 값에 따라 5개 스타터 중 하나의 deep clone을 publishedTmj로 저장. 기존 `Class.loungeMapPreset`, `Class.loungeMapCustom` 컬럼은 **유지(deprecated 마킹만)** — Phase 3 렌더러 전환 후 Phase E에서 drop.

**Tech Stack:** Prisma 6.19, PostgreSQL 16, TypeScript strict, vitest, Node 20, pnpm workspace.

**Scope (Phase 1):**
- Tiled JSON TS 타입 정의
- Prisma 모델 4개 신규 + migration
- 5 시스템 tileset seed + 5 스타터 `.tmj`
- 백필 스크립트 (기존 클래스에 LoungeMap 부여)
- 단위 테스트

**Out of Scope (후속 Phase):**
- 검증기 (Phase 2)
- 렌더러 (Phase 3)
- 콜리전 (Phase 4)
- Zone 격리 (Phase 5)
- 업로드 UI (Phase 6)
- Strict zone (Phase 7)
- Tileset 업로드 UI (Phase 8)

**Spec:** `docs/superpowers/specs/2026-05-20-lounge-spatial-spaces.md`

**Review Gate 주의 (CONSTITUTION 1.2):** Task 3(Prisma migration)는 owner review 필수. PR 생성 후 재헌 승인 받기 전 prod 적용 금지.

---

## File Map

### 새 파일
- `apps/web/src/features/lounge-map/lib/tiled-types.ts`
- `apps/web/src/features/lounge-map/lib/tiled-types.test.ts`
- `apps/web/src/features/lounge-map/starters/garden.tmj`
- `apps/web/src/features/lounge-map/starters/cafe.tmj`
- `apps/web/src/features/lounge-map/starters/office.tmj`
- `apps/web/src/features/lounge-map/starters/library.tmj`
- `apps/web/src/features/lounge-map/starters/hub.tmj`
- `apps/web/src/features/lounge-map/starters/index.ts`
- `apps/web/src/features/lounge-map/starters/starters.test.ts`
- `apps/web/src/features/lounge-map/lib/system-tilesets.ts`
- `apps/web/src/features/lounge-map/lib/system-tilesets.test.ts`
- `apps/web/src/features/lounge-map/lib/phase1-integration.test.ts`
- `apps/web/scripts/generate-starter-tmj.mjs`
- `apps/web/scripts/backfill-lounge-maps.ts`
- `apps/web/scripts/backfill-lounge-maps.test.ts`
- `prisma/migrations/<timestamp>_add_lounge_spatial_spaces/migration.sql` (auto-generated)

### 수정 파일
- `prisma/schema.prisma` (4 모델 추가 + Class 모델 deprecated 주석)
- `prisma/seed.ts` (시스템 tileset 5개 upsert 추가)

### 정적 자산 (이미 존재 — 변경 없음)
- `apps/web/public/lounge/world/garden.png`
- `apps/web/public/lounge/world/cafe.png`
- `apps/web/public/lounge/world/office.png`
- `apps/web/public/lounge/world/library.png`
- `apps/web/public/lounge/world/hub.png`

---

## Task 1: Tiled JSON TS 타입 정의

**Files:**
- Create: `apps/web/src/features/lounge-map/lib/tiled-types.ts`
- Test: `apps/web/src/features/lounge-map/lib/tiled-types.test.ts`

Tiled 1.10 JSON 포맷(`doc.mapeditor.org/en/stable/reference/json-map-format/`)의 우리 시스템 지원 subset만 타입화. 후속 검증기·렌더러가 import 해서 사용.

- [ ] **Step 1: 실패 테스트 작성**

Create `apps/web/src/features/lounge-map/lib/tiled-types.test.ts`:

```typescript
import { describe, it, expectTypeOf } from 'vitest';
import type {
  TiledMap,
  TiledTileLayer,
  TiledObjectLayer,
  TiledObject,
  TiledTilesetRef,
  TiledProperty,
  ZoneIsolation,
} from './tiled-types';

describe('tiled-types', () => {
  it('TiledMap requires orthogonal orientation', () => {
    const map: TiledMap = {
      type: 'map',
      version: '1.10',
      tiledversion: '1.10.2',
      orientation: 'orthogonal',
      renderorder: 'right-down',
      width: 100,
      height: 100,
      tilewidth: 32,
      tileheight: 32,
      infinite: false,
      nextlayerid: 5,
      nextobjectid: 1,
      layers: [],
      tilesets: [],
      properties: [],
    };
    expectTypeOf(map.orientation).toEqualTypeOf<'orthogonal'>();
  });

  it('TiledTileLayer has data array and name', () => {
    const layer: TiledTileLayer = {
      id: 1,
      name: 'background',
      type: 'tilelayer',
      width: 100,
      height: 100,
      x: 0,
      y: 0,
      visible: true,
      opacity: 1,
      data: [0, 0, 0],
    };
    expectTypeOf(layer.data).toEqualTypeOf<number[]>();
  });

  it('TiledObjectLayer carries objects array', () => {
    const layer: TiledObjectLayer = {
      id: 2,
      name: 'zones',
      type: 'objectgroup',
      visible: true,
      opacity: 1,
      x: 0,
      y: 0,
      draworder: 'topdown',
      objects: [],
    };
    expectTypeOf(layer.objects).toEqualTypeOf<TiledObject[]>();
  });

  it('ZoneIsolation is union of three literals', () => {
    const v: ZoneIsolation = 'medium';
    expectTypeOf<ZoneIsolation>().toEqualTypeOf<'loose' | 'medium' | 'strict'>();
    expect(v).toBe('medium');
  });

  it('TiledObject supports polygon shape', () => {
    const obj: TiledObject = {
      id: 1,
      name: '회의실 A',
      type: '',
      x: 100,
      y: 200,
      width: 0,
      height: 0,
      rotation: 0,
      visible: true,
      polygon: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }, { x: 0, y: 50 }],
      properties: [
        { name: 'isolation', type: 'string', value: 'medium' },
      ],
    };
    expect(obj.polygon).toHaveLength(4);
  });

  it('TiledTilesetRef requires firstgid and source or embedded fields', () => {
    const ext: TiledTilesetRef = { firstgid: 1, source: '../tilesets/garden.tsx' };
    expect(ext.firstgid).toBe(1);
  });
});
```

- [ ] **Step 2: 테스트 실행해서 실패 확인**

```bash
pnpm --filter @campfire/web vitest run apps/web/src/features/lounge-map/lib/tiled-types.test.ts
```

Expected: FAIL (module not found)

- [ ] **Step 3: 타입 파일 작성**

Create `apps/web/src/features/lounge-map/lib/tiled-types.ts`:

```typescript
/**
 * Tiled 1.10 JSON 포맷의 우리 시스템 지원 subset.
 * 전체 스펙: https://doc.mapeditor.org/en/stable/reference/json-map-format/
 */

export type ZoneIsolation = 'loose' | 'medium' | 'strict';

export interface TiledPropertyBase<T extends string, V> {
  name: string;
  type: T;
  value: V;
}

export type TiledProperty =
  | TiledPropertyBase<'string', string>
  | TiledPropertyBase<'int', number>
  | TiledPropertyBase<'float', number>
  | TiledPropertyBase<'bool', boolean>
  | TiledPropertyBase<'color', string>
  | TiledPropertyBase<'file', string>;

export interface TiledPoint {
  x: number;
  y: number;
}

export interface TiledObject {
  id: number;
  name: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  visible: boolean;
  /** 다각형이면 폐곡선 vertex(첫·마지막 자동 연결) — 좌표는 (x,y) 기준 상대 */
  polygon?: TiledPoint[];
  /** point object 표시 */
  point?: boolean;
  /** gid 있으면 tile object */
  gid?: number;
  properties?: TiledProperty[];
}

export interface TiledLayerBase {
  id: number;
  name: string;
  visible: boolean;
  opacity: number;
  x: number;
  y: number;
  properties?: TiledProperty[];
}

export interface TiledTileLayer extends TiledLayerBase {
  type: 'tilelayer';
  width: number;
  height: number;
  /** flat 1D 배열, 길이 = width*height, 값은 global tile id (0 = empty) */
  data: number[];
  /** RLE/zlib 압축 형식은 미지원 */
  compression?: never;
  encoding?: never;
}

export interface TiledObjectLayer extends TiledLayerBase {
  type: 'objectgroup';
  draworder: 'topdown' | 'index';
  objects: TiledObject[];
}

export interface TiledGroupLayer extends TiledLayerBase {
  type: 'group';
  layers: TiledLayer[];
}

export type TiledLayer = TiledTileLayer | TiledObjectLayer | TiledGroupLayer;

export interface TiledTilesetRef {
  firstgid: number;
  /** external tileset 참조 */
  source?: string;
  /** embedded tileset일 때 */
  name?: string;
  image?: string;
  imagewidth?: number;
  imageheight?: number;
  tilewidth?: number;
  tileheight?: number;
  tilecount?: number;
  columns?: number;
}

export interface TiledMap {
  type: 'map';
  version: string;
  tiledversion: string;
  orientation: 'orthogonal';
  renderorder: 'right-down' | 'right-up' | 'left-down' | 'left-up';
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  infinite: false;
  nextlayerid: number;
  nextobjectid: number;
  layers: TiledLayer[];
  tilesets: TiledTilesetRef[];
  properties?: TiledProperty[];
  backgroundcolor?: string;
}

/** 헬퍼: properties 배열에서 값 추출 */
export function getProperty<T extends TiledProperty['value']>(
  properties: TiledProperty[] | undefined,
  name: string,
): T | undefined {
  return properties?.find((p) => p.name === name)?.value as T | undefined;
}
```

- [ ] **Step 4: 테스트 통과 확인**

```bash
pnpm --filter @campfire/web vitest run apps/web/src/features/lounge-map/lib/tiled-types.test.ts
```

Expected: PASS (6 passed)

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/lounge-map/lib/tiled-types.ts apps/web/src/features/lounge-map/lib/tiled-types.test.ts
git commit -m "feat(lounge-map): add Tiled JSON TS types for spatial spaces"
```

---

## Task 2: Prisma 모델 추가

**Files:**
- Modify: `prisma/schema.prisma`

본 spec §5.1의 4개 신규 모델 추가. 기존 `Class.loungeMapPreset`, `Class.loungeMapCustom`은 deprecated 마킹만, 컬럼 drop은 Phase E에서.

- [ ] **Step 1: schema.prisma에 모델 추가**

Append to `prisma/schema.prisma` (레포 컨벤션: snake_case `@map` + `@@map`, 가변 길이 String에 `@db.VarChar`):

```prisma
// ==================================================
// Lounge Spatial Spaces (Phase 1 — Tiled foundation)
// ==================================================

model LoungeMap {
  id            String    @id @default(cuid())
  classId       String    @unique @map("class_id")
  class         Class     @relation(fields: [classId], references: [id], onDelete: Cascade)
  name          String    @default("라운지") @db.VarChar(64)

  publishedTmj  Json?     @map("published_tmj")
  publishedAt   DateTime? @map("published_at")
  publishedBy   String?   @map("published_by") @db.VarChar(64)

  draftTmj      Json?     @map("draft_tmj")
  draftAt       DateTime? @map("draft_at")

  derivedMeta   Json?     @map("derived_meta")

  zones         LoungeZone[]
  versions      LoungeMapVersion[]

  createdAt     DateTime  @default(now()) @map("created_at")
  updatedAt     DateTime  @updatedAt @map("updated_at")

  @@map("lounge_maps")
}

model LoungeZone {
  id            String    @id @default(cuid())
  mapId         String    @map("map_id")
  map           LoungeMap @relation(fields: [mapId], references: [id], onDelete: Cascade)
  tiledObjectId Int       @map("tiled_object_id")
  name          String    @db.VarChar(64)
  polygon       Json
  isolation     String    @db.VarChar(8)
  livekitRoom   String?   @map("livekit_room") @db.VarChar(128)
  maxCapacity   Int?      @map("max_capacity")
  metadata      Json?

  @@unique([mapId, name])
  @@index([mapId])
  @@map("lounge_zones")
}

model LoungeTileset {
  id            String    @id @default(cuid())
  scope         String    @db.VarChar(8)
  classId       String?   @map("class_id") @db.VarChar(64)
  name          String    @db.VarChar(64)
  imageUrl      String    @map("image_url") @db.VarChar(512)
  tsxUrl        String?   @map("tsx_url") @db.VarChar(512)
  tileWidth     Int       @map("tile_width")
  tileHeight    Int       @map("tile_height")
  columns       Int
  tileCount     Int       @map("tile_count")
  license       String    @db.VarChar(16)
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
  snapshot      Json
  publishedBy   String    @map("published_by") @db.VarChar(64)
  publishedAt   DateTime  @default(now()) @map("published_at")

  @@index([mapId, publishedAt])
  @@map("lounge_map_versions")
}
```

- [ ] **Step 2: Class 모델에 deprecated 주석 추가**

Edit existing Class 모델 in `prisma/schema.prisma` — `loungeMapPreset` 및 `loungeMapCustom` 컬럼 위에 deprecated 주석:

```prisma
  /// @deprecated Lounge Spatial Spaces Phase 1 도입 후 사용. Phase E에서 drop. 신규 코드는 LoungeMap.publishedTmj 사용.
  loungeMapPreset  String   @default("garden")
  /// @deprecated Lounge Spatial Spaces Phase 1 도입 후 사용. Phase E에서 drop. 신규 코드는 LoungeMap.publishedTmj 사용.
  loungeMapCustom  String?
```

- [ ] **Step 3: Prisma generate**

```bash
pnpm prisma generate
```

Expected: "✔ Generated Prisma Client"

- [ ] **Step 4: TypeScript 컴파일 확인 (스키마 변경이 기존 코드 안 깨는지)**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: PASS (LoungeMap/LoungeZone 등은 아직 import 안 됐으므로 기존 코드 영향 zero)

- [ ] **Step 5: 커밋 (migration은 다음 Task)**

```bash
git add prisma/schema.prisma
git commit -m "feat(lounge-map): add Prisma models for Tiled-based spatial spaces"
```

---

## Task 3: Prisma Migration 생성 + 적용 (REVIEW GATE)

**Files:**
- Create: `prisma/migrations/<timestamp>_add_lounge_spatial_spaces/migration.sql` (auto-gen)

⚠️ **REVIEW GATE** — CONSTITUTION 1.2. Migration SQL 생성 후 자동 적용 금지. PR로 owner 검토 후 적용.

- [ ] **Step 1: Migration SQL 생성 (apply 안 함)**

```bash
pnpm prisma migrate dev --create-only --name add_lounge_spatial_spaces
```

Expected: `prisma/migrations/<timestamp>_add_lounge_spatial_spaces/migration.sql` 파일 생성. DB에는 아직 적용 안 됨.

- [ ] **Step 2: 생성된 SQL 검토**

`prisma/migrations/<timestamp>_add_lounge_spatial_spaces/migration.sql` 열고 확인:
- `CREATE TABLE "LoungeMap"` — classId UNIQUE 제약
- `CREATE TABLE "LoungeZone"` — `@@unique([mapId, name])` → UNIQUE constraint
- `CREATE TABLE "LoungeTileset"` — `@@unique([scope, name])`
- `CREATE TABLE "LoungeMapVersion"` — index on (mapId, publishedAt)
- FK 4개 (LoungeMap.classId → Class.id, LoungeZone.mapId → LoungeMap.id, LoungeMapVersion.mapId → LoungeMap.id) onDelete cascade
- 기존 Class 테이블 변경 없음 (deprecated 주석은 schema only)

이상 없으면 진행. 비정상 변경(예: Class 컬럼 drop) 발견 시 schema.prisma 되돌리고 재생성.

- [ ] **Step 3: 로컬 dev DB에 적용**

```bash
pnpm prisma migrate dev
```

Expected: "✔ Database is now in sync with your schema"

- [ ] **Step 4: 적용 검증 — psql 또는 prisma studio**

```bash
pnpm prisma studio
```

브라우저에서 `LoungeMap`, `LoungeZone`, `LoungeTileset`, `LoungeMapVersion` 4개 테이블 보이는지 확인. 빈 상태여야 함.

또는 SQL 직접:

```bash
psql $DATABASE_URL -c "\dt LoungeMap; \dt LoungeZone; \dt LoungeTileset; \dt LoungeMapVersion;"
```

- [ ] **Step 5: 커밋 (production 적용은 owner approval 후)**

```bash
git add prisma/migrations/
git commit -m "feat(lounge-map): migration for spatial spaces tables"
```

⚠️ Prod 배포 PR 본문에 명시:
> Review Gate: Prisma migration. Owner approval required before deploy.

---

## Task 4: System Tileset 메타 정의

**Files:**
- Create: `apps/web/src/features/lounge-map/lib/system-tilesets.ts`

기존 5개 preset PNG를 "1 타일 = 3200×3200 px" tileset으로 표현하기 위한 메타 상수 + seed 입력 데이터. DB 적용은 Task 6에서.

- [ ] **Step 1: System tileset 상수 정의**

Create `apps/web/src/features/lounge-map/lib/system-tilesets.ts`:

```typescript
/**
 * Phase 1 시스템 tileset — 기존 5개 라운지 preset PNG를
 * 1 타일 = 3200×3200 px 형태의 tileset으로 표현.
 * Phase 8에서 일반 multi-tile tileset 업로드 도입 시 그대로 유지.
 */

export interface SystemTilesetInput {
  /** LoungeTileset.name — .tmj 의 tileset source에서 참조 */
  name: string;
  /** OCI 또는 public/ 정적 경로 */
  imageUrl: string;
  tileWidth: number;
  tileHeight: number;
  columns: number;
  tileCount: number;
  license: 'CC0' | 'Commercial' | 'Custom';
  source: string;
}

export const SYSTEM_TILESETS: SystemTilesetInput[] = [
  {
    name: 'preset-garden',
    imageUrl: '/lounge/world/garden.png',
    tileWidth: 3200,
    tileHeight: 3200,
    columns: 1,
    tileCount: 1,
    license: 'CC0',
    source: 'Phase 1 legacy preset (garden)',
  },
  {
    name: 'preset-cafe',
    imageUrl: '/lounge/world/cafe.png',
    tileWidth: 3200,
    tileHeight: 3200,
    columns: 1,
    tileCount: 1,
    license: 'CC0',
    source: 'Phase 1 legacy preset (cafe)',
  },
  {
    name: 'preset-office',
    imageUrl: '/lounge/world/office.png',
    tileWidth: 3200,
    tileHeight: 3200,
    columns: 1,
    tileCount: 1,
    license: 'CC0',
    source: 'Phase 1 legacy preset (office)',
  },
  {
    name: 'preset-library',
    imageUrl: '/lounge/world/library.png',
    tileWidth: 3200,
    tileHeight: 3200,
    columns: 1,
    tileCount: 1,
    license: 'CC0',
    source: 'Phase 1 legacy preset (library)',
  },
  {
    name: 'preset-hub',
    imageUrl: '/lounge/world/hub.png',
    tileWidth: 3200,
    tileHeight: 3200,
    columns: 1,
    tileCount: 1,
    license: 'CC0',
    source: 'Phase 1 legacy preset (hub)',
  },
];

/** preset name → tileset name 매핑 */
export const PRESET_TO_TILESET: Record<string, string> = {
  garden: 'preset-garden',
  cafe: 'preset-cafe',
  office: 'preset-office',
  library: 'preset-library',
  hub: 'preset-hub',
};
```

- [ ] **Step 2: 단위 테스트 추가**

Create inline in `system-tilesets.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { SYSTEM_TILESETS, PRESET_TO_TILESET } from './system-tilesets';

describe('system-tilesets', () => {
  it('SYSTEM_TILESETS has 5 entries (matching legacy presets)', () => {
    expect(SYSTEM_TILESETS).toHaveLength(5);
  });

  it('all tilesets are CC0 with single 3200x3200 tile', () => {
    for (const ts of SYSTEM_TILESETS) {
      expect(ts.license).toBe('CC0');
      expect(ts.tileWidth).toBe(3200);
      expect(ts.tileHeight).toBe(3200);
      expect(ts.tileCount).toBe(1);
      expect(ts.columns).toBe(1);
    }
  });

  it('PRESET_TO_TILESET covers garden/cafe/office/library/hub', () => {
    expect(Object.keys(PRESET_TO_TILESET).sort()).toEqual(
      ['cafe', 'garden', 'hub', 'library', 'office'],
    );
    for (const name of Object.values(PRESET_TO_TILESET)) {
      expect(SYSTEM_TILESETS.find((t) => t.name === name)).toBeDefined();
    }
  });
});
```

- [ ] **Step 3: 테스트 실행**

```bash
pnpm --filter @campfire/web vitest run apps/web/src/features/lounge-map/lib/system-tilesets.test.ts
```

Expected: PASS (3 passed)

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/lounge-map/lib/system-tilesets.ts apps/web/src/features/lounge-map/lib/system-tilesets.test.ts
git commit -m "feat(lounge-map): define system tileset metadata for legacy presets"
```

---

## Task 5: 스타터 .tmj 파일 5개 작성

**Files:**
- Create: `apps/web/scripts/generate-starter-tmj.mjs`
- Create: `apps/web/src/features/lounge-map/starters/{garden,cafe,office,library,hub}.tmj`
- Create: `apps/web/src/features/lounge-map/starters/index.ts`
- Test: `apps/web/src/features/lounge-map/starters/starters.test.ts`

각 스타터는 100×100 tilelayer(모든 셀이 gid=1, 단일 3200×3200 시스템 tile 참조) + 빈 zones/blocked + 중앙 spawn point. Tiled 1.10 호환.

**로딩 전략 — 중요**: Phase 1에서 `.tmj`는 **server-only**(Node `fs.readFileSync`)로 로드. backfill 스크립트 + 검증기(Phase 2) + Tiled validator 테스트만 사용. 클라이언트 번들 포함은 Phase 3 렌더러 spec에서 처리(별도 API endpoint 또는 webpack rule). 따라서 Phase 1은 webpack/vitest config 변경 불필요.

<details>
<summary>(참고) hand-written .tmj 예시 — 실제로는 Step 1의 generator로 일괄 생성</summary>

```json
{
  "type": "map",
  "version": "1.10",
  "tiledversion": "1.10.2",
  "orientation": "orthogonal",
  "renderorder": "right-down",
  "width": 100,
  "height": 100,
  "tilewidth": 32,
  "tileheight": 32,
  "infinite": false,
  "nextlayerid": 6,
  "nextobjectid": 2,
  "tilesets": [
    {
      "firstgid": 1,
      "source": "preset-garden"
    }
  ],
  "layers": [
    {
      "id": 1,
      "name": "background",
      "type": "tilelayer",
      "x": 0,
      "y": 0,
      "width": 100,
      "height": 100,
      "visible": true,
      "opacity": 1,
      "data": [1]
    },
    {
      "id": 2,
      "name": "blocked",
      "type": "objectgroup",
      "x": 0,
      "y": 0,
      "visible": true,
      "opacity": 1,
      "draworder": "topdown",
      "objects": []
    },
    {
      "id": 3,
      "name": "zones",
      "type": "objectgroup",
      "x": 0,
      "y": 0,
      "visible": true,
      "opacity": 1,
      "draworder": "topdown",
      "objects": []
    },
    {
      "id": 4,
      "name": "spawn",
      "type": "objectgroup",
      "x": 0,
      "y": 0,
      "visible": true,
      "opacity": 1,
      "draworder": "topdown",
      "objects": [
        {
          "id": 1,
          "name": "default",
          "type": "",
          "x": 1600,
          "y": 1600,
          "width": 0,
          "height": 0,
          "rotation": 0,
          "visible": true,
          "point": true
        }
      ]
    }
  ]
}
```

**주의**: background tilelayer의 `data` 배열은 length=width*height=10000이어야 함. 위 예시는 단축 표현으로 `[1]`만 표기. 실제 파일은 generator(Step 1)가 1을 10000번 반복.

</details>

- [ ] **Step 1: Generator 스크립트 작성**

Create `apps/web/scripts/generate-starter-tmj.mjs`:

```javascript
#!/usr/bin/env node
// 5개 스타터 .tmj 일괄 생성. preset 이름과 tileset만 다르고 구조 동일.
// 실행: node apps/web/scripts/generate-starter-tmj.mjs

import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const STARTERS_DIR = join(__dirname, '../src/features/lounge-map/starters');

const PRESETS = ['garden', 'cafe', 'office', 'library', 'hub'];
const WIDTH = 100;
const HEIGHT = 100;

function buildTmj(preset) {
  const data = new Array(WIDTH * HEIGHT).fill(1);
  return {
    type: 'map',
    version: '1.10',
    tiledversion: '1.10.2',
    orientation: 'orthogonal',
    renderorder: 'right-down',
    width: WIDTH,
    height: HEIGHT,
    tilewidth: 32,
    tileheight: 32,
    infinite: false,
    nextlayerid: 6,
    nextobjectid: 2,
    tilesets: [{ firstgid: 1, source: `preset-${preset}` }],
    layers: [
      {
        id: 1, name: 'background', type: 'tilelayer',
        x: 0, y: 0, width: WIDTH, height: HEIGHT,
        visible: true, opacity: 1, data,
      },
      {
        id: 2, name: 'blocked', type: 'objectgroup',
        x: 0, y: 0, visible: true, opacity: 1, draworder: 'topdown', objects: [],
      },
      {
        id: 3, name: 'zones', type: 'objectgroup',
        x: 0, y: 0, visible: true, opacity: 1, draworder: 'topdown', objects: [],
      },
      {
        id: 4, name: 'spawn', type: 'objectgroup',
        x: 0, y: 0, visible: true, opacity: 1, draworder: 'topdown',
        objects: [{
          id: 1, name: 'default', type: '',
          x: 1600, y: 1600, width: 0, height: 0, rotation: 0,
          visible: true, point: true,
        }],
      },
    ],
  };
}

for (const preset of PRESETS) {
  const path = join(STARTERS_DIR, `${preset}.tmj`);
  writeFileSync(path, JSON.stringify(buildTmj(preset), null, 2) + '\n');
  console.log(`✓ ${path}`);
}
```

- [ ] **Step 2: Generator 실행 + 출력 검증**

```bash
node apps/web/scripts/generate-starter-tmj.mjs
```

Expected output:
```
✓ apps/web/src/features/lounge-map/starters/garden.tmj
✓ apps/web/src/features/lounge-map/starters/cafe.tmj
✓ apps/web/src/features/lounge-map/starters/office.tmj
✓ apps/web/src/features/lounge-map/starters/library.tmj
✓ apps/web/src/features/lounge-map/starters/hub.tmj
```

5개 파일 생성 확인:

```bash
ls apps/web/src/features/lounge-map/starters/*.tmj | wc -l
```

Expected: `5`

Generator는 1회성이지만 향후 스타터 재생성 필요할 때 사용하므로 그대로 보존.

- [ ] **Step 3: 서버 측 로더(index.ts) 작성 — fs 기반**

⚠️ **Server-only 모듈** — Node `fs` API 사용. 클라이언트 컴포넌트에서 직접 import 금지. Phase 3 렌더러는 별도 API 또는 webpack rule을 통해 전달.

Create `apps/web/src/features/lounge-map/starters/index.ts`:

```typescript
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { TiledMap } from '../lib/tiled-types';

const moduleDir = dirname(fileURLToPath(import.meta.url));

export type StarterPreset = 'garden' | 'cafe' | 'office' | 'library' | 'hub';

export const STARTER_PRESETS: readonly StarterPreset[] = [
  'garden',
  'cafe',
  'office',
  'library',
  'hub',
] as const;

const cache = new Map<StarterPreset, TiledMap>();

function load(preset: StarterPreset): TiledMap {
  const cached = cache.get(preset);
  if (cached) return cached;
  const path = join(moduleDir, `${preset}.tmj`);
  const parsed = JSON.parse(readFileSync(path, 'utf-8')) as TiledMap;
  cache.set(preset, parsed);
  return parsed;
}

/** 호출자 mutation에서 원본 보호 — 항상 deep clone 반환 */
export function getStarterTmj(preset: StarterPreset): TiledMap {
  return structuredClone(load(preset));
}
```

- [ ] **Step 4: 스타터 테스트 작성**

Create `apps/web/src/features/lounge-map/starters/starters.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { getStarterTmj, STARTER_PRESETS, type StarterPreset } from './index';

describe('starter .tmj files', () => {
  it.each(STARTER_PRESETS)('%s.tmj loads and matches Tiled 1.10 structure', (preset) => {
    const tmj = getStarterTmj(preset as StarterPreset);
    expect(tmj.type).toBe('map');
    expect(tmj.version).toBe('1.10');
    expect(tmj.orientation).toBe('orthogonal');
    expect(tmj.width).toBe(100);
    expect(tmj.height).toBe(100);
    expect(tmj.tilewidth).toBe(32);
    expect(tmj.infinite).toBe(false);
  });

  it.each(STARTER_PRESETS)('%s.tmj has all 4 required layers', (preset) => {
    const names = getStarterTmj(preset as StarterPreset).layers.map((l) => l.name);
    expect(names).toEqual(['background', 'blocked', 'zones', 'spawn']);
  });

  it.each(STARTER_PRESETS)('%s.tmj background data covers full 100x100 grid', (preset) => {
    const tmj = getStarterTmj(preset as StarterPreset);
    const bg = tmj.layers.find((l) => l.name === 'background');
    expect(bg?.type).toBe('tilelayer');
    if (bg?.type === 'tilelayer') {
      expect(bg.data).toHaveLength(100 * 100);
      expect(bg.data.every((gid) => gid === 1)).toBe(true);
    }
  });

  it.each(STARTER_PRESETS)('%s.tmj has one spawn point at map center', (preset) => {
    const tmj = getStarterTmj(preset as StarterPreset);
    const spawn = tmj.layers.find((l) => l.name === 'spawn');
    expect(spawn?.type).toBe('objectgroup');
    if (spawn?.type === 'objectgroup') {
      expect(spawn.objects).toHaveLength(1);
      expect(spawn.objects[0].point).toBe(true);
      expect(spawn.objects[0].x).toBe(1600);
      expect(spawn.objects[0].y).toBe(1600);
    }
  });

  it.each(STARTER_PRESETS)('%s.tmj tileset references preset-%s', (preset) => {
    const tmj = getStarterTmj(preset as StarterPreset);
    expect(tmj.tilesets).toHaveLength(1);
    expect(tmj.tilesets[0].source).toBe(`preset-${preset}`);
    expect(tmj.tilesets[0].firstgid).toBe(1);
  });

  it('getStarterTmj returns deep clone (mutation isolation)', () => {
    const a = getStarterTmj('garden');
    a.width = 999;
    const b = getStarterTmj('garden');
    expect(b.width).toBe(100);
  });
});
```

- [ ] **Step 5: 테스트 실행**

```bash
pnpm --filter @campfire/web vitest run apps/web/src/features/lounge-map/starters/starters.test.ts
```

Expected: PASS (26 tests — 5×5 + 1)

테스트 실패 시: generator가 실제로 5개 .tmj 파일을 만들었는지 (Step 2), fs path가 정상 해석되는지 (`import.meta.url`) 확인.

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/features/lounge-map/starters/ apps/web/scripts/generate-starter-tmj.mjs
git commit -m "feat(lounge-map): add 5 starter .tmj files (server-only, fs-loaded)"
```

---

## Task 6: 시스템 Tileset Seed

**Files:**
- Modify: `prisma/seed.ts` (레포 root)

레포 컨벤션: Prisma seed는 root `prisma/seed.ts`에 있고, `apps/web/package.json`의 `db:seed` 스크립트(`tsx prisma/seed.ts`)로 실행. 모노레포 cross-package import 회피를 위해 **데이터는 인라인 정의**. `apps/web/src/features/lounge-map/lib/system-tilesets.ts`(Task 4)의 SYSTEM_TILESETS와 동일한 5개 entry를 seed에서 직접 정의 — drift 방지 테스트는 Task 8에서.

- [ ] **Step 1: 기존 seed.ts 구조 확인**

```bash
head -10 prisma/seed.ts
```

기존: `main()` 함수 + 마지막 `main().catch(...)`. 본 task는 main() 안에 systemTileset upsert 호출만 추가.

- [ ] **Step 2: seed 함수 추가**

Edit `prisma/seed.ts` — main 함수 마지막(`console.log('Seed completed', ...)` 직전)에 다음 호출 추가, 파일 끝(혹은 main 위)에 함수 정의:

```typescript
// main() 함수 안 가장 아래(seed completed 출력 직전)
await seedSystemTilesets(prisma);
```

함수 정의 (main 위 또는 import 아래):

```typescript
// 주의: apps/web/src/features/lounge-map/lib/system-tilesets.ts 의 SYSTEM_TILESETS와 동기 유지.
// drift 방지 테스트: apps/web/src/features/lounge-map/lib/phase1-integration.test.ts
const SYSTEM_TILESET_SEED = [
  { name: 'preset-garden',  imageUrl: '/lounge/world/garden.png' },
  { name: 'preset-cafe',    imageUrl: '/lounge/world/cafe.png' },
  { name: 'preset-office',  imageUrl: '/lounge/world/office.png' },
  { name: 'preset-library', imageUrl: '/lounge/world/library.png' },
  { name: 'preset-hub',     imageUrl: '/lounge/world/hub.png' },
] as const;

async function seedSystemTilesets(prisma: PrismaClient) {
  console.log('Seeding system tilesets...');
  const now = new Date();
  for (const ts of SYSTEM_TILESET_SEED) {
    await prisma.loungeTileset.upsert({
      where: { scope_name: { scope: 'system', name: ts.name } },
      update: {
        imageUrl: ts.imageUrl,
        tileWidth: 3200,
        tileHeight: 3200,
        columns: 1,
        tileCount: 1,
        license: 'CC0',
        source: `Phase 1 legacy preset (${ts.name.replace('preset-', '')})`,
        approvedAt: now,
      },
      create: {
        scope: 'system',
        name: ts.name,
        imageUrl: ts.imageUrl,
        tileWidth: 3200,
        tileHeight: 3200,
        columns: 1,
        tileCount: 1,
        license: 'CC0',
        source: `Phase 1 legacy preset (${ts.name.replace('preset-', '')})`,
        approvedAt: now,
      },
    });
  }
  console.log(`✓ ${SYSTEM_TILESET_SEED.length} system tilesets seeded`);
}
```

- [ ] **Step 3: Seed 실행**

```bash
pnpm db:seed
```

Expected (기존 seed 출력 + 추가):
```
Seeding system tilesets...
✓ 5 system tilesets seeded
Seed completed: { admin: 'admin@likelion.org', ... }
```

- [ ] **Step 4: DB 검증**

```bash
psql $DATABASE_URL -c "SELECT name, license, tile_count FROM lounge_tilesets WHERE scope = 'system' ORDER BY name;"
```

Expected: 5 rows (`preset-cafe`, `preset-garden`, `preset-hub`, `preset-library`, `preset-office`), license=CC0, tile_count=1.

- [ ] **Step 5: 커밋**

```bash
git add prisma/seed.ts
git commit -m "feat(lounge-map): seed system tilesets from legacy presets"
```

---

## Task 7: 백필 스크립트 작성

**Files:**
- Create: `apps/web/scripts/backfill-lounge-maps.ts`
- Test: `apps/web/scripts/backfill-lounge-maps.test.ts`

기존 모든 Class에 대해 `loungeMapPreset` 값을 읽고 해당 스타터 .tmj 로 LoungeMap row 생성. idempotent (재실행 안전).

- [ ] **Step 1: 백필 로직 단위 테스트 작성**

Create `apps/web/scripts/backfill-lounge-maps.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildLoungeMapInput } from './backfill-lounge-maps';

describe('buildLoungeMapInput', () => {
  it('returns Tiled JSON cloned from starter for given preset', () => {
    const result = buildLoungeMapInput({
      classId: 'cls-123',
      preset: 'garden',
      publishedBy: 'system-backfill',
    });
    expect(result.classId).toBe('cls-123');
    expect(result.publishedTmj).toBeDefined();
    expect((result.publishedTmj as any).tilesets[0].source).toBe('preset-garden');
    expect(result.publishedBy).toBe('system-backfill');
    expect(result.publishedAt).toBeInstanceOf(Date);
  });

  it('falls back to garden when preset is unknown', () => {
    const result = buildLoungeMapInput({
      classId: 'cls-456',
      preset: 'mystery',
      publishedBy: 'system-backfill',
    });
    expect((result.publishedTmj as any).tilesets[0].source).toBe('preset-garden');
  });

  it('returns deep cloned tmj — mutating result does not affect starter', () => {
    const r1 = buildLoungeMapInput({ classId: 'a', preset: 'cafe', publishedBy: 's' });
    (r1.publishedTmj as any).width = 9999;
    const r2 = buildLoungeMapInput({ classId: 'b', preset: 'cafe', publishedBy: 's' });
    expect((r2.publishedTmj as any).width).toBe(100);
  });
});
```

- [ ] **Step 2: 테스트 실행해서 실패 확인**

```bash
pnpm --filter @campfire/web vitest run apps/web/scripts/backfill-lounge-maps.test.ts
```

Expected: FAIL (module not found)

- [ ] **Step 3: 백필 스크립트 구현**

Create `apps/web/scripts/backfill-lounge-maps.ts`:

```typescript
#!/usr/bin/env tsx
/**
 * 기존 Class.loungeMapPreset 값을 읽어 LoungeMap row 백필.
 *
 * 사용:
 *   pnpm --filter @campfire/web tsx scripts/backfill-lounge-maps.ts --dry
 *   pnpm --filter @campfire/web tsx scripts/backfill-lounge-maps.ts
 *
 * Idempotent — 이미 LoungeMap 있는 클래스는 skip.
 */

import { PrismaClient, type Prisma } from '@prisma/client';
import { getStarterTmj, type StarterPreset } from '../src/features/lounge-map/starters';

const VALID_PRESETS: StarterPreset[] = ['garden', 'cafe', 'office', 'library', 'hub'];

export interface BackfillInput {
  classId: string;
  preset: string;
  publishedBy: string;
}

export function buildLoungeMapInput(input: BackfillInput): Prisma.LoungeMapUncheckedCreateInput {
  const preset = (VALID_PRESETS.includes(input.preset as StarterPreset)
    ? input.preset
    : 'garden') as StarterPreset;
  return {
    classId: input.classId,
    name: '라운지',
    publishedTmj: getStarterTmj(preset) as unknown as Prisma.InputJsonValue,
    publishedAt: new Date(),
    publishedBy: input.publishedBy,
  };
}

async function main() {
  const dryRun = process.argv.includes('--dry');
  const prisma = new PrismaClient();
  try {
    const classes = await prisma.class.findMany({
      select: { id: true, loungeMapPreset: true },
    });
    console.log(`Found ${classes.length} classes.`);

    let created = 0;
    let skipped = 0;
    for (const cls of classes) {
      const existing = await prisma.loungeMap.findUnique({ where: { classId: cls.id } });
      if (existing) {
        skipped += 1;
        continue;
      }
      if (dryRun) {
        console.log(`[dry] would create LoungeMap for class=${cls.id} preset=${cls.loungeMapPreset}`);
        created += 1;
        continue;
      }
      await prisma.loungeMap.create({
        data: buildLoungeMapInput({
          classId: cls.id,
          preset: cls.loungeMapPreset,
          publishedBy: 'system-backfill',
        }),
      });
      created += 1;
    }
    console.log(`Done. created=${created}, skipped=${skipped}, dryRun=${dryRun}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith('backfill-lounge-maps.ts')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
```

- [ ] **Step 4: 테스트 통과 확인**

```bash
pnpm --filter @campfire/web vitest run apps/web/scripts/backfill-lounge-maps.test.ts
```

Expected: PASS (3 passed)

- [ ] **Step 5: Dry-run으로 동작 확인**

```bash
pnpm --filter @campfire/web tsx scripts/backfill-lounge-maps.ts --dry
```

Expected output (예시):
```
Found 12 classes.
[dry] would create LoungeMap for class=cls-abc123 preset=garden
[dry] would create LoungeMap for class=cls-def456 preset=cafe
...
Done. created=12, skipped=0, dryRun=true
```

- [ ] **Step 6: 실제 백필 실행 (로컬 dev DB만)**

```bash
pnpm --filter @campfire/web tsx scripts/backfill-lounge-maps.ts
```

Expected:
```
Found 12 classes.
Done. created=12, skipped=0, dryRun=false
```

- [ ] **Step 7: 결과 검증**

```bash
psql $DATABASE_URL -c "SELECT COUNT(*) AS lounge_maps FROM \"LoungeMap\"; SELECT COUNT(*) AS classes FROM \"Class\";"
```

두 카운트가 일치해야 함.

- [ ] **Step 8: 재실행 idempotency 확인**

```bash
pnpm --filter @campfire/web tsx scripts/backfill-lounge-maps.ts
```

Expected: `created=0, skipped=12` (이미 다 만들어졌으므로).

- [ ] **Step 9: 커밋**

```bash
git add apps/web/scripts/backfill-lounge-maps.ts apps/web/scripts/backfill-lounge-maps.test.ts
git commit -m "feat(lounge-map): add idempotent backfill script for existing classes"
```

---

## Task 8: 통합 sanity test

**Files:**
- Create: `apps/web/src/features/lounge-map/lib/phase1-integration.test.ts`

Phase 1 전체가 일관성 있는지 통합 점검 — 5 preset → 5 starter → 5 system tileset → backfill 결과의 cross-reference.

- [ ] **Step 1: 통합 테스트 작성**

Create `apps/web/src/features/lounge-map/lib/phase1-integration.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { getStarterTmj, STARTER_PRESETS, type StarterPreset } from '../starters';
import { SYSTEM_TILESETS, PRESET_TO_TILESET } from './system-tilesets';

const testDir = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(testDir, '../../../../../..');

describe('Phase 1 integration — starter ↔ tileset ↔ preset', () => {
  it.each(STARTER_PRESETS)('starter %s references a system tileset that exists', (preset) => {
    const tmj = getStarterTmj(preset as StarterPreset);
    const tilesetSource = tmj.tilesets[0].source;
    const tilesetExists = SYSTEM_TILESETS.some((t) => t.name === tilesetSource);
    expect(tilesetExists).toBe(true);
  });

  it('PRESET_TO_TILESET covers all starter presets', () => {
    for (const preset of STARTER_PRESETS) {
      expect(PRESET_TO_TILESET[preset]).toBeDefined();
      const tmj = getStarterTmj(preset as StarterPreset);
      expect(PRESET_TO_TILESET[preset]).toBe(tmj.tilesets[0].source);
    }
  });

  it('all 5 starters have identical structure (only tileset differs)', () => {
    const baseline = getStarterTmj('garden');
    baseline.tilesets[0].source = 'NORMALIZED';
    for (const preset of STARTER_PRESETS) {
      const tmj = getStarterTmj(preset as StarterPreset);
      tmj.tilesets[0].source = 'NORMALIZED';
      expect(tmj).toEqual(baseline);
    }
  });

  it('prisma/seed.ts SYSTEM_TILESET_SEED matches SYSTEM_TILESETS (drift check)', () => {
    // root prisma/seed.ts 인라인 데이터와 system-tilesets.ts 가 동기 유지되는지 확인.
    // seed.ts 변경 시 본 테스트 갱신 필수.
    const seedPath = join(REPO_ROOT, 'prisma/seed.ts');
    const seedSrc = readFileSync(seedPath, 'utf-8');
    for (const ts of SYSTEM_TILESETS) {
      expect(seedSrc).toContain(`name: '${ts.name}'`);
      expect(seedSrc).toContain(`imageUrl: '${ts.imageUrl}'`);
    }
  });
});
```

- [ ] **Step 2: 테스트 실행**

```bash
pnpm --filter @campfire/web vitest run apps/web/src/features/lounge-map/lib/phase1-integration.test.ts
```

Expected: PASS (8 passed)

- [ ] **Step 3: 전체 verify 게이트 통과 확인**

```bash
pnpm verify
```

Expected: lint + typecheck + test 모두 통과. 1 단계라도 실패하면 멈춰서 원인 진단.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/lounge-map/lib/phase1-integration.test.ts
git commit -m "test(lounge-map): integration sanity for phase 1 foundation"
```

---

## Task 9: PR 생성 + WORKLOG 갱신

**Files:**
- Modify: `WORKLOG.md`

- [ ] **Step 1: WORKLOG 갱신**

Edit `WORKLOG.md` — 오늘 날짜 섹션에 다음 항목 추가:

```markdown
### 2026-05-20 (이어서)
- feat(lounge-map): Phase 1 — Tiled 데이터 모델 + 5 스타터 .tmj + 백필
  - Prisma 신규 모델: LoungeMap, LoungeZone, LoungeTileset, LoungeMapVersion
  - 5개 시스템 tileset(preset-{garden,cafe,office,library,hub}) seed
  - 5개 스타터 .tmj — 1×1 background tile + 빈 zones/blocked + 중앙 spawn
  - idempotent 백필 스크립트, 기존 클래스 N개 LoungeMap 생성
  - 다음: Phase 2 (Tiled validator)
```

- [ ] **Step 2: 커밋**

```bash
git add WORKLOG.md
git commit -m "docs(worklog): lounge-map phase 1 complete"
```

- [ ] **Step 3: 브랜치 push + PR 생성**

```bash
git push -u origin feature/lounge-map-phase-1
gh pr create --title "feat(lounge-map): Phase 1 — Tiled 데이터 모델 + 스타터 키트" --body "$(cat <<'EOF'
## Summary
- Prisma 신규 모델 4개 (LoungeMap, LoungeZone, LoungeTileset, LoungeMapVersion) + migration
- 5개 시스템 tileset (legacy preset PNG 재활용)
- 5개 스타터 .tmj (Tiled 1.10 호환, 1×1 background + 빈 zones/blocked + 중앙 spawn)
- 백필 스크립트 — 기존 모든 Class에 LoungeMap row 생성

**Spec:** `docs/superpowers/specs/2026-05-20-lounge-spatial-spaces.md`
**Plan:** `docs/superpowers/plans/2026-05-20-lounge-spatial-spaces-phase-1.md`

## Review Gate
⚠️ **Prisma migration 포함 — owner 승인 후 prod 적용**

## Out of Scope
- 검증기 (Phase 2)
- 렌더러 — 학생 화면은 기존 그대로 (Phase 3에서 신규 데이터 사용 전환)
- 업로드 UI (Phase 6)

## Test plan
- [x] `pnpm verify` 통과
- [x] 스타터 .tmj 5종 vitest 통과
- [x] 백필 스크립트 dry-run + 실제 실행 후 idempotent 검증
- [ ] Owner: prod DB migration plan 검토

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

---

## Done Criteria

Phase 1 완료 기준:
- [ ] 모든 Task 1~9 커밋 완료
- [ ] `pnpm verify` exit 0
- [ ] 로컬 DB에 LoungeMap N개 (= Class N개), LoungeTileset 5개 (system scope)
- [ ] 학생 라운지 화면 변경 zero (기존 렌더러 그대로 동작)
- [ ] PR 생성, owner review 대기

**다음 Plan**: `docs/superpowers/plans/2026-05-20-lounge-spatial-spaces-phase-2.md` (Tiled validator + normalizer) — 본 plan 머지 후 작성.
