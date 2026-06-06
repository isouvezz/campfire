-- 클래스당 LECTURE 채널 1개 보장(부분 유니크). get-or-create의 P2002 처리가 이 인덱스로 유효화됨.
-- Prisma DSL은 부분 유니크 미지원 → raw SQL. 테이블/컬럼은 @@map/@map 기준("channels"/"class_id").
CREATE UNIQUE INDEX IF NOT EXISTS "channels_class_id_lecture_key" ON "channels" ("class_id") WHERE "type" = 'LECTURE';
