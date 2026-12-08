-- 088 (D-094): which chat, the launched agent or which loop wrote a journal line, beyond its
-- channel. Null for the console and Pono's own readings.
ALTER TABLE journal ADD COLUMN origin text CHECK (length(origin) <= 120);
CREATE INDEX journal_channel ON journal (organization_id, channel, id DESC);
