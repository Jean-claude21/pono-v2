-- 136 (D-141): variables Pono fills itself. A generated secret, or the address of the database Pono
-- made on the person's database tool, has a production value beside the development one: the sandbox
-- gets the development value, the hosting the production one. A person's own value stays development
-- only (D-007). The table keeps its policy (0014): these are new columns only.
ALTER TABLE project_variables
  ADD COLUMN sealed_production text,
  ADD COLUMN origin text NOT NULL DEFAULT 'person' CHECK (origin IN ('person', 'generated', 'database'));
