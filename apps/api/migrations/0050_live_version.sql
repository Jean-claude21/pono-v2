-- 098: the version a person put back online, until a newer production deployment replaces it.
ALTER TABLE projects ADD COLUMN live_deployment text CHECK (live_deployment IS NULL OR char_length(live_deployment) <= 80);
ALTER TABLE projects ADD COLUMN live_deployment_at timestamptz;
