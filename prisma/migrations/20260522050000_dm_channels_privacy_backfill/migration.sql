-- DM 채널 접근권한 백필 fix (audit 2026-05-22 critical)
-- 기존 DM 채널은 isPrivate=false로 생성돼 같은 클래스 동급생이 canAccessChannelContent
-- 통과해 메시지 조회 가능했음. isPrivate=true + allowManagerBypass=false로 격상하고
-- 채널명 'dm:userIdA:userIdB' 에서 두 참가자 ID를 추출해 channel_members rows 채워
-- 새 canAccessChannelContent 경로(explicit access)로만 통과하게 함.

-- 1. DM 채널 privacy 강제
UPDATE channels
SET is_private = TRUE,
    allow_manager_bypass = FALSE
WHERE type = 'DM';

-- 2. channel_members 백필 (name 'dm:A:B' 파싱). 이미 존재하면 ON CONFLICT 무시.
INSERT INTO channel_members (id, channel_id, user_id, created_at)
SELECT
  gen_random_uuid()::text,
  c.id,
  split_part(c.name, ':', 2),
  c.created_at
FROM channels c
WHERE c.type = 'DM'
  AND array_length(string_to_array(c.name, ':'), 1) = 3
  AND split_part(c.name, ':', 2) IN (SELECT id FROM users)
ON CONFLICT (channel_id, user_id) DO NOTHING;

INSERT INTO channel_members (id, channel_id, user_id, created_at)
SELECT
  gen_random_uuid()::text,
  c.id,
  split_part(c.name, ':', 3),
  c.created_at
FROM channels c
WHERE c.type = 'DM'
  AND array_length(string_to_array(c.name, ':'), 1) = 3
  AND split_part(c.name, ':', 3) IN (SELECT id FROM users)
ON CONFLICT (channel_id, user_id) DO NOTHING;
