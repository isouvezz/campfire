-- CreateTable
CREATE TABLE "channel_hides" (
    "user_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "hidden_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_hides_pkey" PRIMARY KEY ("user_id","channel_id")
);

-- CreateIndex
CREATE INDEX "channel_hides_user_id_idx" ON "channel_hides"("user_id");

-- AddForeignKey
ALTER TABLE "channel_hides" ADD CONSTRAINT "channel_hides_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_hides" ADD CONSTRAINT "channel_hides_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
