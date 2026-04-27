-- 공지 채널 백필: ANNOUNCEMENT 채널이 없는 클래스에 '공지' 자동 추가
-- 멱등 (반복 실행해도 안전)
INSERT INTO "channels" ("id", "class_id", "name", "type", "position", "is_private", "created_at")
SELECT
  gen_random_uuid()::text,
  c.id,
  '공지',
  'ANNOUNCEMENT',
  COALESCE((SELECT MAX(position) + 1000 FROM "channels" WHERE class_id = c.id), 1000),
  false,
  NOW()
FROM "classes" c
WHERE NOT EXISTS (
  SELECT 1 FROM "channels" WHERE class_id = c.id AND type = 'ANNOUNCEMENT'
);
