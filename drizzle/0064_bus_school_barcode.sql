-- School bus: which codes the buses read (docs/SCHOOL-BUS.md «Ways to read a child»). Additive: nothing existing is changed.
--
-- The bus card (a signed QR, replaceable when lost) is always read. school_barcode lets a school also accept the child's school barcode
-- (the 16 digits printed in «بطاقات الباركود», the one the attendance round reads), so a school that already printed those needs no new
-- card. It is off until the operations manager switches it on: that barcode is not signed and cannot be replaced like the bus card.
ALTER TABLE khotwa_bus_settings ADD COLUMN school_barcode INTEGER NOT NULL DEFAULT 0 CHECK (school_barcode IN (0, 1));
