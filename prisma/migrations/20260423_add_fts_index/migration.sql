-- Add GIN index for full-text search on message content
-- Uses 'simple' config: language-agnostic tokenization on whitespace/punctuation (works with Korean)
CREATE INDEX idx_messages_content_fts ON messages
  USING GIN (to_tsvector('simple', content));
