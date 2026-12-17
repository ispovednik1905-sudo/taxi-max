CREATE TABLE IF NOT EXISTS chats (
  chat_id BIGINT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('DIALOG', 'CHAT', 'CHANNEL')),
  title TEXT,
  can_write BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS chats_targets_idx
  ON chats (chat_id)
  WHERE active AND can_write;

CREATE TABLE IF NOT EXISTS order_publications (
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  chat_id BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'published', 'failed')),
  message_mid TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (order_id, chat_id)
);