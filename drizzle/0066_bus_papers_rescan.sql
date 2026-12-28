-- A driver adds his own papers once (docs/SCHOOL-BUS.md «The driver's digital papers»). Additive: nothing existing is changed.
--
-- The papers table (khotwa_bus_documents, migration 0058) already holds one current paper of each kind for each bus and each driver. A driver may now add the
-- periodic inspection and the vehicle registration of the bus he crews, and his own driving licence and residence permit. A paper that is there is fixed: the driver
-- can scan it again only once it has expired, or after the transport's office asked him to (this column). The office can always replace a paper in its own tab.
-- rescan_requested_at is the day-and-time the office asked ('' = not asked); a new scan, by the driver or the office, clears it.
ALTER TABLE khotwa_bus_documents ADD COLUMN rescan_requested_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE khotwa_bus_documents ADD COLUMN rescan_requested_by_name TEXT NOT NULL DEFAULT '';
