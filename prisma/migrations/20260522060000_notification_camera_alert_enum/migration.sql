-- NotificationType 에 CAMERA_OFF_ALERT 추가 (별도 migration = 별도 트랜잭션으로 commit).
-- enum ADD VALUE는 같은 트랜잭션 내에서 사용 불가하므로 테이블 생성과 분리.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'CAMERA_OFF_ALERT';
