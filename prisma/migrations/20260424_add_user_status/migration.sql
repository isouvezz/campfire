-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ONLINE', 'IDLE', 'DND', 'INVISIBLE');

-- AlterTable
ALTER TABLE "users" ADD COLUMN "status" "UserStatus" NOT NULL DEFAULT 'ONLINE';
ALTER TABLE "users" ADD COLUMN "status_message" VARCHAR(50);
ALTER TABLE "users" ADD COLUMN "status_emoji" VARCHAR(10);
ALTER TABLE "users" ADD COLUMN "status_expires_at" TIMESTAMP(3);
