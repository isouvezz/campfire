-- Update default for existing rows that still hold the 'char-01' placeholder
ALTER TABLE "users" ALTER COLUMN "lounge_character" SET DEFAULT 'doux';
UPDATE "users" SET "lounge_character" = 'doux' WHERE "lounge_character" = 'char-01';
