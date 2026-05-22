-- 카메라 미점등 감지 기능 롤백 (v1 #289 + v2 #296 제거).
-- 자동 캡쳐(captures)·PiP·라운지 카메라는 무관하므로 보존한다.

-- 1. 잔여 카메라 알림 제거 (enum 값 제거 시 cast 실패 방지)
DELETE FROM "notifications" WHERE "type" = 'CAMERA_OFF_ALERT';

-- 2. 카메라 감지 테이블 제거 (FK 의존 순서)
DROP TABLE IF EXISTS "camera_off_reports";
DROP TABLE IF EXISTS "camera_states";
DROP TABLE IF EXISTS "camera_alert_configs";

-- 3. NotificationType enum에서 CAMERA_OFF_ALERT 제거 (postgres enum 값 제거 표준 패턴)
ALTER TYPE "NotificationType" RENAME TO "NotificationType_old";
CREATE TYPE "NotificationType" AS ENUM ('THREAD_REPLY', 'GROUP_MENTION');
ALTER TABLE "notifications" ALTER COLUMN "type" TYPE "NotificationType" USING ("type"::text::"NotificationType");
DROP TYPE "NotificationType_old";
