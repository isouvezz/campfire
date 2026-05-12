-- CreateTable
CREATE TABLE "channel_dwell_sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "duration_ms" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_dwell_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "channel_dwell_sessions_user_id_channel_id_started_at_idx" ON "channel_dwell_sessions"("user_id", "channel_id", "started_at");

-- CreateIndex
CREATE INDEX "channel_dwell_sessions_user_id_class_id_started_at_idx" ON "channel_dwell_sessions"("user_id", "class_id", "started_at");

-- CreateIndex
CREATE INDEX "channel_dwell_sessions_class_id_started_at_idx" ON "channel_dwell_sessions"("class_id", "started_at");

-- CreateIndex
CREATE INDEX "channel_dwell_sessions_ended_at_idx" ON "channel_dwell_sessions"("ended_at");

-- AddForeignKey
ALTER TABLE "channel_dwell_sessions" ADD CONSTRAINT "channel_dwell_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_dwell_sessions" ADD CONSTRAINT "channel_dwell_sessions_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_dwell_sessions" ADD CONSTRAINT "channel_dwell_sessions_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

