-- AlterEnum
ALTER TYPE "UserStatus" ADD VALUE 'OFFLINE';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "status_updated_at" TIMESTAMP(3);
