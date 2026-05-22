-- FK 인덱스 누락 fix (audit 2026-05-22 DB Critical)
--
-- channel_members + voice_participants: unique(channelId, userId) prefix가 channelId만 cover.
-- userId 단독 검색은 full scan 발생 → userId 단일 인덱스 추가.
-- channelId 단독은 unique prefix로 자동 cover되지만 명시적으로 추가해 plan 명확화.
--
-- CONCURRENTLY 미사용: prisma migrate deploy는 migration을 트랜잭션으로 실행해
-- CONCURRENTLY가 불가. 두 테이블 모두 소규모라 일반 CREATE INDEX의 짧은 SHARE lock
-- (build 중 write 블록, read 허용)으로 충분.

CREATE INDEX IF NOT EXISTS "channel_members_channel_id_idx" ON "channel_members"("channel_id");
CREATE INDEX IF NOT EXISTS "channel_members_user_id_idx" ON "channel_members"("user_id");

CREATE INDEX IF NOT EXISTS "voice_participants_channel_id_idx" ON "voice_participants"("channel_id");
CREATE INDEX IF NOT EXISTS "voice_participants_user_id_idx" ON "voice_participants"("user_id");

-- channel_read_states.user_id는 unique(user_id, channel_id) prefix로 이미 cover됨. 추가 X.
