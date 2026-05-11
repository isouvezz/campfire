-- CreateTable
CREATE TABLE "user_channel_favorites" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "position" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_channel_favorites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_channel_favorites_user_id_position_idx" ON "user_channel_favorites"("user_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "user_channel_favorites_user_id_channel_id_key" ON "user_channel_favorites"("user_id", "channel_id");

-- AddForeignKey
ALTER TABLE "user_channel_favorites" ADD CONSTRAINT "user_channel_favorites_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_channel_favorites" ADD CONSTRAINT "user_channel_favorites_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
