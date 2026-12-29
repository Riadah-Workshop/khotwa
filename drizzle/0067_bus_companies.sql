-- A transport company that serves several schools (docs/SCHOOL-BUS.md «The transport company»). Additive: nothing existing is changed, and every account keeps working exactly as it did.
--
-- A company has a name and the schools the system administrator gives it (a school belongs to one company at most). Its owner, its operations manager and its drivers are each ONE
-- account, made in their home school as before, with one password. In every other school they may work in, the account has a LINK: a second, ordinary school account that has no
-- password of its own and cannot sign in, and that the person reaches only by switching school from inside his own session. So everything a school records (trips, crew, papers,
-- the log) still belongs to an account of that school, and nothing in the rest of the system had to learn about companies.
--   company_id : the company an account belongs to ('' = none: a school's own account, as before)
--   linked_to  : for a link, the id of the person's own account ('' = this is the person's own account)
--   scope      : 'all' = linked to every school of the company, now and later (the operations manager's default); 'some' = only the schools chosen
--   denied     : the actions the owner switched off for this person, comma separated ('' = everything the kind may do, as today)
CREATE TABLE IF NOT EXISTS khotwa_bus_companies (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  created_by_name TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS khotwa_bus_companies_name_idx ON khotwa_bus_companies (lower(name));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS khotwa_bus_company_schools (
  company_id TEXT NOT NULL REFERENCES khotwa_bus_companies(id) ON DELETE CASCADE,
  school_id TEXT NOT NULL REFERENCES khotwa_schools(id),
  added_at TEXT NOT NULL,
  PRIMARY KEY (company_id, school_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS khotwa_bus_company_schools_school_idx ON khotwa_bus_company_schools (school_id);
--> statement-breakpoint
ALTER TABLE khotwa_bus_accounts ADD COLUMN company_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE khotwa_bus_accounts ADD COLUMN linked_to TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE khotwa_bus_accounts ADD COLUMN scope TEXT NOT NULL DEFAULT 'some';
--> statement-breakpoint
ALTER TABLE khotwa_bus_accounts ADD COLUMN denied TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_bus_accounts_link_idx ON khotwa_bus_accounts (linked_to) WHERE linked_to <> '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_bus_accounts_company_idx ON khotwa_bus_accounts (company_id) WHERE company_id <> '';
