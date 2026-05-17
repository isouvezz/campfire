-- CreateEnum
CREATE TYPE "DwellType" AS ENUM ('CHAT_CHANNEL', 'VOICE_CHANNEL', 'LOUNGE', 'DM', 'VIDEO_LECTURE');

-- CreateEnum
CREATE TYPE "LoungePositionKind" AS ENUM ('SPAWN', 'SAMPLE');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "last_heartbeat_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "dwell_sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "class_id" TEXT,
    "type" "DwellType" NOT NULL,
    "target_id" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMP(3),
    "meta_json" JSONB,

    CONSTRAINT "dwell_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lounge_positions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "kind" "LoungePositionKind" NOT NULL DEFAULT 'SAMPLE',
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "captured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lounge_positions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dwell_sessions_user_id_started_at_idx" ON "dwell_sessions"("user_id", "started_at");

-- CreateIndex
CREATE INDEX "dwell_sessions_class_id_type_started_at_idx" ON "dwell_sessions"("class_id", "type", "started_at");

-- CreateIndex
CREATE INDEX "dwell_sessions_user_id_type_ended_at_idx" ON "dwell_sessions"("user_id", "type", "ended_at");

-- CreateIndex
CREATE INDEX "dwell_sessions_user_id_type_target_id_ended_at_idx" ON "dwell_sessions"("user_id", "type", "target_id", "ended_at");

-- CreateIndex
CREATE INDEX "lounge_positions_class_id_captured_at_idx" ON "lounge_positions"("class_id", "captured_at");

-- CreateIndex
CREATE UNIQUE INDEX "lounge_positions_user_id_class_id_kind_key" ON "lounge_positions"("user_id", "class_id", "kind");

-- AddForeignKey
ALTER TABLE "dwell_sessions" ADD CONSTRAINT "dwell_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dwell_sessions" ADD CONSTRAINT "dwell_sessions_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lounge_positions" ADD CONSTRAINT "lounge_positions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lounge_positions" ADD CONSTRAINT "lounge_positions_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
