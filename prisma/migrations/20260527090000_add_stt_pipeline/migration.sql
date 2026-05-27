-- STT 파이프라인 Phase 1 — Prisma 모델 4개 + SttStatus enum.
-- docs/stt-pipeline.md § 10. CONSTITUTION § 1.2 Tier 2 (신규 모델만, 파괴적 변경 0).

-- 1. SttStatus enum
CREATE TYPE "SttStatus" AS ENUM ('IN_PROGRESS', 'UPLOADED', 'MERGED', 'COMPLETED', 'FAILED');

-- 2. stt_transcripts
CREATE TABLE "stt_transcripts" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "status" "SttStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "segment_count" INTEGER NOT NULL DEFAULT 0,
    "duration_ms" INTEGER,
    "message_count" INTEGER,
    "participant_count" INTEGER,
    "merged_oci_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "stt_transcripts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "stt_transcripts_class_id_created_at_idx" ON "stt_transcripts"("class_id", "created_at" DESC);
CREATE INDEX "stt_transcripts_status_idx" ON "stt_transcripts"("status");

ALTER TABLE "stt_transcripts" ADD CONSTRAINT "stt_transcripts_class_id_fkey"
    FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. stt_segments
CREATE TABLE "stt_segments" (
    "id" TEXT NOT NULL,
    "transcript_id" TEXT NOT NULL,
    "segment_seq" INTEGER NOT NULL,
    "daglo_id" TEXT NOT NULL,
    "oci_key" TEXT NOT NULL,
    "duration_ms" INTEGER,
    "message_count" INTEGER,
    "started_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stt_segments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "stt_segments_transcript_id_segment_seq_key" ON "stt_segments"("transcript_id", "segment_seq");

ALTER TABLE "stt_segments" ADD CONSTRAINT "stt_segments_transcript_id_fkey"
    FOREIGN KEY ("transcript_id") REFERENCES "stt_transcripts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 4. stt_failover_logs
CREATE TABLE "stt_failover_logs" (
    "id" TEXT NOT NULL,
    "transcript_id" TEXT NOT NULL,
    "from_daglo_id" TEXT NOT NULL,
    "to_daglo_id" TEXT,
    "reason" VARCHAR(32) NOT NULL,
    "disruption_ms" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stt_failover_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "stt_failover_logs_transcript_id_idx" ON "stt_failover_logs"("transcript_id");

ALTER TABLE "stt_failover_logs" ADD CONSTRAINT "stt_failover_logs_transcript_id_fkey"
    FOREIGN KEY ("transcript_id") REFERENCES "stt_transcripts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 5. student_consents
CREATE TABLE "student_consents" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "consented" BOOLEAN NOT NULL,
    "consented_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_consents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "student_consents_user_id_class_id_key" ON "student_consents"("user_id", "class_id");
CREATE INDEX "student_consents_class_id_idx" ON "student_consents"("class_id");

ALTER TABLE "student_consents" ADD CONSTRAINT "student_consents_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
