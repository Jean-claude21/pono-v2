-- 093: the picture a hosting takes of a site and of each deployment, so the console shows sites
-- as images (the « planche-contact »). Only the provider's address is kept; the console reads the
-- bytes through Pono (no third-party request from the browser). Both tables already have RLS.
ALTER TABLE projects ADD COLUMN picture_url text CHECK (picture_url IS NULL OR picture_url ~ '^https://');
ALTER TABLE deployments ADD COLUMN picture_url text CHECK (picture_url IS NULL OR picture_url ~ '^https://');
