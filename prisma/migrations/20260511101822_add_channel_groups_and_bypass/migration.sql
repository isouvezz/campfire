-- Migration: add_channel_groups_and_bypass
-- Adds allowManagerBypass column to channels and creates channel_groups join table.

-- Step 1: Add allow_manager_bypass column to channels (default true = no behavioural change for existing rows)
ALTER TABLE "channels" ADD COLUMN "allow_manager_bypass" BOOLEAN NOT NULL DEFAULT true;

-- Step 2: Create channel_groups join table
CREATE TABLE "channel_groups" (
    "channel_id" TEXT NOT NULL,
    "group_id"   TEXT NOT NULL,
    "added_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_groups_pkey" PRIMARY KEY ("channel_id", "group_id")
);

-- Step 3: Index for reverse-lookup (which channels are affected when a group changes)
CREATE INDEX "channel_groups_group_id_idx" ON "channel_groups"("group_id");

-- Step 4: Foreign keys with cascade delete
ALTER TABLE "channel_groups" ADD CONSTRAINT "channel_groups_channel_id_fkey"
    FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "channel_groups" ADD CONSTRAINT "channel_groups_group_id_fkey"
    FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
