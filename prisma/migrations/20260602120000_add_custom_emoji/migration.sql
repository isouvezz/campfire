-- CreateTable
CREATE TABLE "custom_emojis" (
  "id" TEXT NOT NULL,
  "class_id" TEXT NOT NULL,
  "name" VARCHAR(48) NOT NULL,
  "image_url" VARCHAR(500) NOT NULL,
  "mime_type" VARCHAR(64) NOT NULL,
  "created_by_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "custom_emojis_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "custom_emojis_class_id_name_key" ON "custom_emojis"("class_id", "name");
CREATE INDEX "custom_emojis_class_id_idx" ON "custom_emojis"("class_id");
ALTER TABLE "custom_emojis" ADD CONSTRAINT "custom_emojis_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "custom_emojis" ADD CONSTRAINT "custom_emojis_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
