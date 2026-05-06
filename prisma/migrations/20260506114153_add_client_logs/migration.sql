-- 클라이언트 측 사고/품질 로그 — 트러블슈팅 전용. 90일 retention(PR δ).
CREATE TABLE "client_logs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "level" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "context" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "client_logs_created_at_idx" ON "client_logs"("created_at" DESC);
CREATE INDEX "client_logs_user_id_idx" ON "client_logs"("user_id");
CREATE INDEX "client_logs_source_idx" ON "client_logs"("source");

ALTER TABLE "client_logs" ADD CONSTRAINT "client_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
