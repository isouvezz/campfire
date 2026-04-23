-- Add optional description (topic) column to channels
ALTER TABLE channels ADD COLUMN description VARCHAR(200);
