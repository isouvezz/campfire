-- ClassRole rework: TA -> ASSISTANT (data migration via text-cast),
-- and add ASSISTANT, MANAGER, MENTOR. Remove TA.
--
-- 한 transaction 안에서 ALTER TYPE ... ADD VALUE 후 같은 값을 즉시 사용하면
-- "unsafe use of new value" 에러가 발생한다. (PG 15 까지의 제약, PG 16에서 일부 완화)
-- prisma migrate는 단일 transaction으로 실행되므로 ADD VALUE를 사용하지 않고
-- "rename old → create new → text-cast → drop old" 패턴으로 한 번에 enum을 교체한다.

-- Step 1: existing TA enrollments → ASSISTANT (text 비교라 enum 라벨 무관)
--   role 컬럼은 ClassRole enum이므로 동일 enum 안의 라벨 변경은 불가.
--   Step 2의 text-cast 단계에서 일괄 변환되도록 임시 컬럼으로 옮긴다.
ALTER TABLE "enrollments" ADD COLUMN "role_text" TEXT;
UPDATE "enrollments"
  SET "role_text" = CASE
    WHEN "role"::text = 'TA' THEN 'ASSISTANT'
    ELSE "role"::text
  END;

-- Step 2: rebuild enum
ALTER TYPE "ClassRole" RENAME TO "ClassRole_old";
CREATE TYPE "ClassRole" AS ENUM ('INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT');

-- Step 3: column 교체 — 임시 text 컬럼을 새 enum으로 cast 후 원래 컬럼에 다시 채워넣음
ALTER TABLE "enrollments"
  ALTER COLUMN "role" DROP DEFAULT,
  ALTER COLUMN "role" TYPE "ClassRole" USING "role_text"::"ClassRole";

-- Step 4: 정리
ALTER TABLE "enrollments" DROP COLUMN "role_text";
DROP TYPE "ClassRole_old";

-- Step 5: schema.prisma의 @default(STUDENT)와 일치 — drift 방지
ALTER TABLE "enrollments" ALTER COLUMN "role" SET DEFAULT 'STUDENT';
