-- AlterTable
ALTER TABLE "classes" ADD COLUMN     "branding_image" VARCHAR(500),
ADD COLUMN     "branding_mode" TEXT NOT NULL DEFAULT 'inherit',
ADD COLUMN     "branding_text" VARCHAR(40),
ADD COLUMN     "color_preset" VARCHAR(16);

-- CreateTable
CREATE TABLE "daily_popups" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "content_json" JSONB NOT NULL,
    "updated_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "daily_popups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_popup_views" (
    "user_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "last_seen_date" DATE NOT NULL,

    CONSTRAINT "daily_popup_views_pkey" PRIMARY KEY ("user_id","class_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "daily_popups_class_id_key" ON "daily_popups"("class_id");

-- AddForeignKey
ALTER TABLE "daily_popups" ADD CONSTRAINT "daily_popups_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_popups" ADD CONSTRAINT "daily_popups_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_popup_views" ADD CONSTRAINT "daily_popup_views_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_popup_views" ADD CONSTRAINT "daily_popup_views_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

