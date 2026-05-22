-- 활동 데이터 신뢰도 P1 (D1).
-- 과거 부정확 데이터 말소 (owner 결정: 새로 쌓는 데이터만 신뢰 보장).
-- channel_dwell_sessions는 dwell_sessions로 일원화되어 폐기.
-- audit_logs·messages 등 콘텐츠/감사 로그는 보존.

TRUNCATE TABLE "activity_sessions";
TRUNCATE TABLE "dwell_sessions";

-- DropTable
DROP TABLE "channel_dwell_sessions";
