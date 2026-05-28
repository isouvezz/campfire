-- NotificationType에 USER_MENTION 추가 (비파괴 enum ADD VALUE).
-- 직접 @user 멘션 알림용. 기존 THREAD_REPLY/GROUP_MENTION 데이터 영향 없음.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'USER_MENTION';
