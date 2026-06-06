-- Add LECTURE to ChannelType enum (additive, safe)
ALTER TYPE "ChannelType" ADD VALUE IF NOT EXISTS 'LECTURE';
