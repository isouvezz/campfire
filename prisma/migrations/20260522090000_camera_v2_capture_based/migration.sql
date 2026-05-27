-- 카메라 v2 (캡쳐 기반) — v1 폴링 스키마 정리 + off-report 버퍼 추가.

-- 1. CameraAlertConfig: thresholdSec 제거
ALTER TABLE "camera_alert_configs" DROP COLUMN IF EXISTS "threshold_sec";

-- 2. CameraState: 폴링용 컬럼 제거 + lastSeenAt 추가
ALTER TABLE "camera_states" DROP COLUMN IF EXISTS "last_off_at";
ALTER TABLE "camera_states" DROP COLUMN IF EXISTS "last_on_at";
ALTER TABLE "camera_states" DROP COLUMN IF EXISTS "alerted_at";
ALTER TABLE "camera_states" ADD COLUMN IF NOT EXISTS "last_seen_at" TIMESTAMP(3);

-- 3. CameraOffReport: off-report 버퍼
CREATE TABLE "camera_off_reports" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "reported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "camera_off_reports_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "camera_off_reports_user_id_job_id_key" ON "camera_off_reports"("user_id", "job_id");
CREATE INDEX "camera_off_reports_job_id_idx" ON "camera_off_reports"("job_id");
ALTER TABLE "camera_off_reports" ADD CONSTRAINT "camera_off_reports_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "camera_off_reports" ADD CONSTRAINT "camera_off_reports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
