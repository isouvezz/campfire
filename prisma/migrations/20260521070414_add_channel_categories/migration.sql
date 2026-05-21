-- AlterTable
ALTER TABLE "channels" ADD COLUMN     "category_id" TEXT;

-- CreateTable
CREATE TABLE "channel_categories" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "position" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "channel_categories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "channel_categories_class_id_position_idx" ON "channel_categories"("class_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "channel_categories_class_id_name_key" ON "channel_categories"("class_id", "name");

-- CreateIndex
CREATE INDEX "channels_class_id_category_id_position_idx" ON "channels"("class_id", "category_id", "position");

-- AddForeignKey
ALTER TABLE "channels" ADD CONSTRAINT "channels_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "channel_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_categories" ADD CONSTRAINT "channel_categories_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
