-- FK 인덱스 누락 fix (audit 2026-05-22 DB Critical)
--
-- channel_members + voice_participants: unique(channelId, userId) prefix가 channelId만 cover.
-- userId 단독 검색은 full scan 발생 → userId 단일 인덱스 추가.
-- channelId 단독은 unique prefix로 자동 cover되지만 명시적으로 추가해 plan 명확화.
--
-- 운영 적용 주의:
-- CREATE INDEX CONCURRENTLY는 transaction 밖 실행 필요. prisma migrate는 default tx로
-- 적용하므로 운영 적용은 수동 권장:
--   psql -h <host> -U <user> -d <db> -f migration.sql
-- 로컬/staging은 'CONCURRENTLY' 제거 후 prisma migrate dev.

CREATE INDEX CONCURRENTLY IF NOT EXISTS "channel_members_channel_id_idx" ON "channel_members"("channel_id");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "channel_members_user_id_idx" ON "channel_members"("user_id");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "voice_participants_channel_id_idx" ON "voice_participants"("channel_id");
CREATE INDEX CONCURRENTLY IF NOT EXISTS "voice_participants_user_id_idx" ON "voice_participants"("user_id");

-- channel_read_states.user_id는 unique(user_id, channel_id) prefix로 이미 cover됨. 추가 X.
