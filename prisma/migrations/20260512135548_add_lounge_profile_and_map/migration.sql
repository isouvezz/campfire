-- AlterTable
ALTER TABLE "classes" ADD COLUMN     "lounge_map_custom" VARCHAR(64),
ADD COLUMN     "lounge_map_preset" VARCHAR(16) NOT NULL DEFAULT 'garden';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "lounge_character" VARCHAR(16) NOT NULL DEFAULT 'char-01',
ADD COLUMN     "lounge_color_hue" INTEGER NOT NULL DEFAULT 0;
