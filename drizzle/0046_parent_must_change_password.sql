-- A parent's temporary password must be changed before anything else (lib/parent-password.ts, docs/ACCOUNT-SECURITY.md).
--
-- The school creates a parent's account with a temporary password, shown once to the member of staff who hands it over; until now the parent could
-- keep it for ever. must_change_password is set to 1 when the school creates the account with a new temporary password or resets it, and back to 0
-- when the parent chooses a new one. Parents who already have an account keep 0: nothing changes for them until their password is next reset.
ALTER TABLE khotwa_parent_identities ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1));
