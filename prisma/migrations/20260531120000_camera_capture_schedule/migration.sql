-- AlterTable
ALTER TABLE "classes" ALTER COLUMN "camera_capture_enabled" SET DEFAULT false;
ALTER TABLE "classes" ADD COLUMN "camera_capture_schedule" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "classes" ADD COLUMN "camera_capture_exclude_holidays" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "classes" ADD COLUMN "camera_capture_manual_holidays" JSONB NOT NULL DEFAULT '[]';

-- 기존 클래스는 모두 캡쳐 OFF로 초기화(스케줄 미설정 = 캡쳐 안 함)
UPDATE "classes" SET "camera_capture_enabled" = false;
