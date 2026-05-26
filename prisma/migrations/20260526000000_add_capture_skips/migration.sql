-- CaptureSkip 모델 추가 + Capture 얼굴인식 nullable 컬럼 추가.
-- NOTE: CaptureSkipReason enum ADD VALUE는 별도 트랜잭션에서 사용 가능해야 하므로
-- 먼저 CREATE TYPE으로 신규 enum을 생성합니다.

-- 1. CaptureSkipReason enum 생성
CREATE TYPE "CaptureSkipReason" AS ENUM ('CAMERA_OFF', 'CAPTURE_FAILED', 'UPLOAD_FAILED');

-- 2. capture_skips 테이블 생성
CREATE TABLE "capture_skips" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "captured_at" TIMESTAMP(3) NOT NULL,
    "reason" "CaptureSkipReason" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "capture_skips_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "capture_skips_user_id_job_id_key" ON "capture_skips"("user_id", "job_id");
CREATE INDEX "capture_skips_class_id_captured_at_idx" ON "capture_skips"("class_id", "captured_at" DESC);

ALTER TABLE "capture_skips" ADD CONSTRAINT "capture_skips_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "capture_skips" ADD CONSTRAINT "capture_skips_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. captures 테이블에 얼굴인식 nullable 컬럼 추가
ALTER TABLE "captures" ADD COLUMN "face_confidence" DOUBLE PRECISION;
ALTER TABLE "captures" ADD COLUMN "face_box" JSONB;
