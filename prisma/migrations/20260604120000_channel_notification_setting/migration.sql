-- CreateEnum
CREATE TYPE "ChannelNotifLevel" AS ENUM ('MENTIONS', 'NONE');

-- CreateTable
CREATE TABLE "channel_notification_settings" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "level" "ChannelNotifLevel" NOT NULL DEFAULT 'MENTIONS',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "channel_notification_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "channel_notification_settings_user_id_idx" ON "channel_notification_settings"("user_id");

-- CreateUniqueIndex
CREATE UNIQUE INDEX "channel_notification_settings_user_id_channel_id_key" ON "channel_notification_settings"("user_id", "channel_id");

-- AddForeignKey
ALTER TABLE "channel_notification_settings" ADD CONSTRAINT "channel_notification_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_notification_settings" ADD CONSTRAINT "channel_notification_settings_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
