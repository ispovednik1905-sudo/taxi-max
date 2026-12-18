ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS what_to_deliver TEXT;
