-- CreateTable
CREATE TABLE "lounge_messages" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "text" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "lounge_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lounge_messages_class_id_created_at_idx" ON "lounge_messages"("class_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "lounge_messages_class_id_deleted_at_idx" ON "lounge_messages"("class_id", "deleted_at");

-- AddForeignKey
ALTER TABLE "lounge_messages" ADD CONSTRAINT "lounge_messages_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lounge_messages" ADD CONSTRAINT "lounge_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
