-- CreateTable
CREATE TABLE "dm_hides" (
    "user_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "hidden_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dm_hides_pkey" PRIMARY KEY ("user_id","channel_id")
);

-- CreateIndex
CREATE INDEX "dm_hides_user_id_idx" ON "dm_hides"("user_id");

-- AddForeignKey
ALTER TABLE "dm_hides" ADD CONSTRAINT "dm_hides_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dm_hides" ADD CONSTRAINT "dm_hides_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
