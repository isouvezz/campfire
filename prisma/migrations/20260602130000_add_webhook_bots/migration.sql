-- CreateTable
CREATE TABLE "webhook_bots" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webhook_bots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "webhook_bots_user_id_key" ON "webhook_bots"("user_id");

-- CreateIndex
CREATE INDEX "webhook_bots_class_id_idx" ON "webhook_bots"("class_id");

-- AddForeignKey
ALTER TABLE "webhook_bots" ADD CONSTRAINT "webhook_bots_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_bots" ADD CONSTRAINT "webhook_bots_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

