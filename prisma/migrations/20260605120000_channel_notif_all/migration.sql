-- AlterEnum
ALTER TYPE "ChannelNotifLevel" ADD VALUE 'ALL';

-- CreateIndex
CREATE INDEX "channel_notification_settings_channel_id_idx" ON "channel_notification_settings"("channel_id");
