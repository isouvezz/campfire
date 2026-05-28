-- AlterTable
ALTER TABLE "client_logs" ADD COLUMN     "app_version" TEXT,
ADD COLUMN     "browser" TEXT,
ADD COLUMN     "diagnostics" JSONB,
ADD COLUMN     "fingerprint" TEXT,
ADD COLUMN     "os" TEXT,
ADD COLUMN     "pathname" TEXT,
ADD COLUMN     "stack" TEXT,
ALTER COLUMN "message" SET DATA TYPE VARCHAR(1000);

-- CreateIndex
CREATE INDEX "client_logs_pathname_idx" ON "client_logs"("pathname");

-- CreateIndex
CREATE INDEX "client_logs_fingerprint_idx" ON "client_logs"("fingerprint");
