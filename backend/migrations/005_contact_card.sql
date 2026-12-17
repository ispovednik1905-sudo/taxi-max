ALTER TABLE order_publications
  ADD COLUMN IF NOT EXISTS contact_mid TEXT;