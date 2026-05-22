-- 카메라 상태 모니터링 (spec 2026-05-22-camera-status-monitoring)

CREATE TABLE "camera_states" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "is_on" BOOLEAN NOT NULL DEFAULT true,
    "last_off_at" TIMESTAMP(3),
    "last_on_at" TIMESTAMP(3),
    "alerted_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "camera_states_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "camera_states_class_id_user_id_key" ON "camera_states"("class_id", "user_id");
CREATE INDEX "camera_states_class_id_idx" ON "camera_states"("class_id");
ALTER TABLE "camera_states" ADD CONSTRAINT "camera_states_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "camera_states" ADD CONSTRAINT "camera_states_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "camera_alert_configs" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "threshold_sec" INTEGER NOT NULL DEFAULT 300,
    "recipient_user_ids" TEXT[],
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "camera_alert_configs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "camera_alert_configs_class_id_key" ON "camera_alert_configs"("class_id");
ALTER TABLE "camera_alert_configs" ADD CONSTRAINT "camera_alert_configs_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
