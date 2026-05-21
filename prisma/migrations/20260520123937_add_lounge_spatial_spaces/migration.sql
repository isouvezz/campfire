-- CreateTable
CREATE TABLE "lounge_maps" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "name" VARCHAR(64) NOT NULL DEFAULT '라운지',
    "published_tmj" JSONB,
    "published_at" TIMESTAMP(3),
    "published_by" VARCHAR(64),
    "draft_tmj" JSONB,
    "draft_at" TIMESTAMP(3),
    "derived_meta" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lounge_maps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lounge_zones" (
    "id" TEXT NOT NULL,
    "map_id" TEXT NOT NULL,
    "tiled_object_id" INTEGER NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "polygon" JSONB NOT NULL,
    "isolation" VARCHAR(8) NOT NULL,
    "livekit_room" VARCHAR(128),
    "max_capacity" INTEGER,
    "metadata" JSONB,

    CONSTRAINT "lounge_zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lounge_tilesets" (
    "id" TEXT NOT NULL,
    "scope" VARCHAR(8) NOT NULL,
    "class_id" TEXT,
    "name" VARCHAR(64) NOT NULL,
    "image_url" VARCHAR(512) NOT NULL,
    "tsx_url" VARCHAR(512),
    "tile_width" INTEGER NOT NULL,
    "tile_height" INTEGER NOT NULL,
    "columns" INTEGER NOT NULL,
    "tile_count" INTEGER NOT NULL,
    "license" VARCHAR(16) NOT NULL,
    "source" VARCHAR(255),
    "approved_by" VARCHAR(64),
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lounge_tilesets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lounge_map_versions" (
    "id" TEXT NOT NULL,
    "map_id" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "published_by" VARCHAR(64) NOT NULL,
    "published_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lounge_map_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lounge_maps_class_id_key" ON "lounge_maps"("class_id");

-- CreateIndex
CREATE INDEX "lounge_zones_map_id_idx" ON "lounge_zones"("map_id");

-- CreateIndex
CREATE UNIQUE INDEX "lounge_zones_map_id_name_key" ON "lounge_zones"("map_id", "name");

-- CreateIndex
CREATE INDEX "lounge_tilesets_scope_class_id_idx" ON "lounge_tilesets"("scope", "class_id");

-- CreateIndex
CREATE UNIQUE INDEX "lounge_tilesets_scope_name_key" ON "lounge_tilesets"("scope", "name");

-- CreateIndex
CREATE INDEX "lounge_map_versions_map_id_published_at_idx" ON "lounge_map_versions"("map_id", "published_at");

-- AddForeignKey
ALTER TABLE "lounge_maps" ADD CONSTRAINT "lounge_maps_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lounge_zones" ADD CONSTRAINT "lounge_zones_map_id_fkey" FOREIGN KEY ("map_id") REFERENCES "lounge_maps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lounge_map_versions" ADD CONSTRAINT "lounge_map_versions_map_id_fkey" FOREIGN KEY ("map_id") REFERENCES "lounge_maps"("id") ON DELETE CASCADE ON UPDATE CASCADE;
