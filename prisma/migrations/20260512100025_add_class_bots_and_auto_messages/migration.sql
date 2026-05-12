-- CreateTable
CREATE TABLE "class_bots" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "class_bots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auto_messages" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "cron" VARCHAR(64) NOT NULL,
    "content" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "next_run_at" TIMESTAMP(3),
    "last_run_at" TIMESTAMP(3),
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auto_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "class_bots_class_id_key" ON "class_bots"("class_id");

-- CreateIndex
CREATE UNIQUE INDEX "class_bots_user_id_key" ON "class_bots"("user_id");

-- CreateIndex
CREATE INDEX "auto_messages_class_id_enabled_idx" ON "auto_messages"("class_id", "enabled");

-- CreateIndex
CREATE INDEX "auto_messages_next_run_at_idx" ON "auto_messages"("next_run_at");

-- AddForeignKey
ALTER TABLE "class_bots" ADD CONSTRAINT "class_bots_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_bots" ADD CONSTRAINT "class_bots_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auto_messages" ADD CONSTRAINT "auto_messages_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auto_messages" ADD CONSTRAINT "auto_messages_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auto_messages" ADD CONSTRAINT "auto_messages_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
