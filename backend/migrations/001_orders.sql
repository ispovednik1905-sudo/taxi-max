CREATE TABLE IF NOT EXISTS orders (
  id BIGSERIAL PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('taxi', 'buy_deliver', 'delivery', 'sober_driver')),
  from_address TEXT,
  from_district TEXT,
  to_address TEXT,
  to_district TEXT,
  what_to_buy TEXT,
  phone TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  user_id BIGINT NOT NULL,
  source_chat_id BIGINT NOT NULL,
  publication_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (publication_status IN ('pending', 'published', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ
);
