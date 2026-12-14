-- The time of day a child is to leave («10:30», Riyadh time), asked for with the date of a leave request (lib/leave-requests.ts).
-- It must fall inside the school's hours (lib/school-calendar.ts). Requests made before this column existed keep '' (the whole day).
ALTER TABLE khotwa_leave_requests ADD COLUMN leave_time TEXT NOT NULL DEFAULT '';
