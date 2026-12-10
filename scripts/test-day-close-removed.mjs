// The old «start my day» / «close my day» screens and the bulk-close route are gone (C11 of docs/DUPLICATES-AUDIT.md). The work desk
// was only ever opened in its plain mode, so nothing a user could reach was removed. Old saved links (#day-start, #day-end) still
// open the work desk.
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {assertions} from './support/checks.mjs';

let checks = 0;
const {ok, eq} = assertions(() => { checks += 1; });

for (const file of ['app/day-close-report.tsx', 'lib/day-summary.ts', 'lib/desk-close.ts', 'app/api/desk-close/route.ts']) ok(!existsSync(file), `${file} is gone`);

const desk = readFileSync('app/work-desk.tsx', 'utf8');
for (const word of ['DayCloseReport', '/api/desk-close', 'closeAll', 'day-close-mode', "mode==='start'", "mode==='end'", 'desk-bulk-tools']) ok(!desk.includes(word), `work-desk.tsx still has ${word}`);
ok(/export default function WorkDesk\(\{data,busy,onTask,onRefresh,initialCase,onProfile\}/.test(desk), 'the work desk takes no mode');

const dashboard = readFileSync('app/dashboard.tsx', 'utf8');
ok(/hash==='day-start'\|\|hash==='day-end'\?'desk':hash/.test(dashboard), 'old #day-start and #day-end links open the work desk');
eq((dashboard.match(/<WorkDesk /g) || []).length, 1, 'one place opens the work desk');
ok(!/<WorkDesk [^>]*mode=/.test(dashboard), 'nobody passes a mode');

// The data the old route wrote is untouched: its table stays in the migrations.
ok(/desk_closures/.test(readFileSync('drizzle/0016_aspiring_the_twelve.sql', 'utf8')), 'the desk_closures table is kept');
console.log(`ok: day-close code removed (${checks} checks)`);
