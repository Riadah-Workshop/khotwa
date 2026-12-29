-- How a bus reads its children: with the driver's phone (the camera, or a reader joined to the phone) or with the readers fixed in the bus. One or the other, chosen for each bus
-- by the operator (docs/SCHOOL-BUS.md «Who reads the children»). A bus that already has a live fixed reader keeps reading with it; every other bus reads with the driver's phone.
ALTER TABLE khotwa_buses ADD COLUMN read_by TEXT NOT NULL DEFAULT 'phone';
--> statement-breakpoint
UPDATE khotwa_buses SET read_by = 'readers' WHERE id IN (SELECT bus_id FROM khotwa_bus_devices WHERE revoked_at = '');
