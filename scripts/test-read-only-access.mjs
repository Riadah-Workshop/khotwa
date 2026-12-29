// Run: node --experimental-strip-types scripts/test-read-only-access.mjs  (needs the `typescript` dev dependency)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const transpile=file=>ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const policy={};new Function('exports',transpile('lib/access-policy.ts'))(policy);

// Writes are decided by the signed session role only. An e-mail address never
// grants or removes write access.
const WRITERS=['main_admin','deputy'];
const VIEWERS=['manager','absence_officer','bus_staff','parent','fushati_admin','fushati_agent'];
for(const role of WRITERS){assert.equal(policy.isReadOnlyRole(role),false,role);assert.equal(policy.readOnlyWriteResponse(role),null,role);}
for(const role of [...VIEWERS,'unknown-future-role']){assert.equal(policy.isReadOnlyRole(role),true,role);}
// No role = a service caller that authenticates with its own secret key; the route checks it.
for(const role of [null,undefined,'']){assert.equal(policy.isReadOnlyRole(role),false,String(role));assert.equal(policy.readOnlyWriteResponse(role),null,String(role));}
const denied=policy.readOnlyWriteResponse('manager');
assert.equal(denied.status,403);assert.match((await denied.json()).error,/للمشاهدة/);
assert.equal(denied.headers.get('cache-control'),'no-store');
assert.equal(Object.hasOwn(policy,'isReadOnlyEmail'),false,'e-mail based policy must not come back');

// Run the real exported handlers with a read-only role and dependencies that
// throw on use: a denied request must not reach DB, payload parsing, or proxies.
let role='manager',email='anyone@example.test';
const auth={};new Function('exports','require',transpile('app/chatgpt-auth.ts'))(auth,specifier=>{
 if(specifier.endsWith('access-policy'))return policy;
 if(specifier==='next/headers')return {headers:async()=>{const h=new Headers({'oai-authenticated-user-id':'test-user','oai-authenticated-user-email':email});if(role){h.set('oai-authenticated-user-role',role);h.set('oai-authenticated-user-school-id','default');}return h;}};
 if(specifier==='next/navigation')return {redirect:()=>{throw Error('Unexpected redirect')}};
 if(specifier.endsWith('registrar-name'))return {registrarName:(_,address)=>address};
 throw Error('Unexpected auth import: '+specifier);
});
for(const viewer of VIEWERS){role=viewer;assert.equal((await auth.denyReadOnlyWrite()).status,403,viewer);}
for(const writer of WRITERS){role=writer;assert.equal(await auth.denyReadOnlyWrite(),null,writer);}
role=null;assert.equal(await auth.denyReadOnlyWrite(),null,'service caller without a session role');

const files=['data','siblings','parents','reply-templates','initial-import','parents/service','messages','visitors','visits','school-work','evidence-file','student-care','student-care/import','student-import','leave','absence-notices','activity-offers','child-info','family','complaints','absence-officers','attendance-report'];
for(const viewer of VIEWERS){
role=viewer;
for(const name of files){
 const file=`app/api/${name}/route.ts`,out={};
 let locked=false;
 const unused=new Proxy(()=>{throw Error('Write dependency reached');},{get:()=>unused,apply:()=>{if(locked)throw Error('Write dependency reached');return unused;}});
 const require=specifier=>specifier.endsWith('chatgpt-auth')?auth:unused;
 new Function('exports','require',transpile(file))(out,require);locked=true;
 const request=new Proxy({}, {get(){throw Error('Request payload read before authorization');}});
 const response=await out.POST(request);
 assert.equal(response.status,403,viewer+' '+name);
 assert.match((await response.json()).error,/للمشاهدة/,name);
}
}

// Every active write route either calls denyReadOnlyWrite() or is listed here with the
// reason it has its own protection. A NEW write route that does neither fails this
// test, so a second-layer guard cannot be forgotten silently. Retired routes (410) are skipped.
const OWN_PROTECTION={
 'account/profile/route.ts':'gateway: the school\'s staff accounts only (Student Affairs Agent, school manager, absence officer); each edits its own account only, never school records',
 'admin/route.ts':'gateway and route: system administrator only',
 'admin/diagnostics/route.ts':'gateway and route: system administrator only',
 'admin/students/route.ts':'gateway and route: system administrator only',
 'admin/restore/route.ts':'gateway and route: system administrator only',
 'admin/fushati/route.ts':'gateway and route: system administrator only',
 'app/report/route.ts':'every signed-in role may send a problem report, the read-only manager included; it carries no school data and only adds to the diagnostics counters',
 'fushati/receipts/route.ts':'cafeteria roles are checked inside the route',
 'fushati/topup/route.ts':'parent-only: the route refuses every other role and starts a payment only for a child of the signed-in parent',
 'webhooks/moyasar/route.ts':'public webhook verified by the signature in its address; it only asks the provider about our own invoice',
 'fushati/inventory/route.ts':'stock changes need the inventory_manage permission in the item\'s own cafeteria, checked inside the route; the gateway keeps managers out of this path',
 'fushati/presence/route.ts':'only cafeteria agents write attendance and only the system administrator or a cafeteria administrator write the rest; each operation checks its role inside the route',
 'inbox/route.ts':'every role may read its own inbox and mark its own notices read (the one write the read-only manager and the parent have); sending needs Student Affairs or the system administrator and withdrawing needs the school that wrote it, each checked inside the route',
 'fushati/subscription/route.ts':'only the cafeteria administrator (pays) and the system administrator (everything else) are served; every operation checks its role inside the route, and the gateway keeps the school manager out of this path',
 'fushati/route.ts':'cafeteria roles are checked per operation inside the route',
 'parent/password/route.ts':'parent changes the own password only',
 'parent/email/route.ts':'a parent adds, changes and removes the own optional e-mail only, with the current password asked every time; the route refuses every other role, and the gateway keeps every other role out of /api/parent/',
 'parent/leave/route.ts':'a parent asks for her own children and takes back her own requests only; the gateway keeps every other role out of /api/parent/',
 'parent/absence/route.ts':'a parent reports her own children absent and changes or cancels her own notices only; the gateway keeps every other role out of /api/parent/',
 'parent/complaints/route.ts':'a parent opens, answers, reads and closes his own children\'s complaints only (each child must be on his own grant); the gateway keeps every other role out of /api/parent/',
 'parent/family/route.ts':'a parent writes, changes and removes the custody record and the ideas of his own children only (each child must be on his own grant); the gateway keeps every other role out of /api/parent/',
 'parent/family/file/route.ts':'a parent attaches and removes files on his own notes, custody record and complaints only (each child must be on his own grant); the gateway keeps every other role out of /api/parent/',
 'parent/child-info/route.ts':'a parent adds, changes and deletes his own children\'s emergency contacts and notes only (each child must be on his own grant); the gateway keeps every other role out of /api/parent/',
 'parent/activities/route.ts':'a parent answers for her own children only (the child must be on her own grant); the gateway keeps every other role out of /api/parent/',
 'parent/bus/route.ts':'a parent puts, changes and removes the pick-up place of his own children only, with his consent in so many words (each child must be on his own grant in a school he is linked to); the route refuses every other role, and the gateway keeps every other role out of /api/parent/',
 'parent/absence/file/route.ts':'a parent attaches a file to her own notice only; the gateway keeps every other role out of /api/parent/',
 'parent/push/route.ts':'a parent registers and removes her own phone for notifications only; the gateway keeps every other role out of /api/parent/',
 'bus/route.ts':'the bus staff\'s own API: the route serves bus staff only (checked inside), the crew only on the buses they crew, and the operator only on his own school\'s buses; every step is a row written for the signed school',
 'bus/documents/route.ts':'the papers of the school\'s buses and drivers: the route serves the transport\'s office only (the owner, the operations manager, the administrator inside the school; checked inside), every row and file belongs to the signed school, a driver or an escort is refused',
 'bus/company/route.ts':'the owner\'s page for his transport company: the route serves the company\'s owner only (an operations manager, a driver, an escort, the office and every other role are refused; checked inside), the person is looked up and must belong to the owner\'s own company, and every change is to the person\'s own account (the accounts he has in other schools follow it)',
 'bus/my-documents/route.ts':'the driver\'s own digital papers: the route serves a driver only (an escort, the office and every other role are refused; checked inside), a paper is his own or one of a bus he crews now, every row and file belongs to the signed school, and a paper that is there is fixed for him until it has ended or the office asks for a new scan',
 'bus-device/route.ts':'a reader fixed in a bus: no session, the device key (checked against its hash) identifies it, and it can only send a child\'s card for the open trip of its own bus',
 'absence-officer/route.ts':'the one write the absence officer has: the route serves the absence officer only (checked inside), only today and only until 10:00 Riyadh time, and only the three attendance statuses; the gateway keeps every other role out and the officer in',
 'trip-cleanup/route.ts':'gateway: system administrator only (no check inside the route)',
 'visit/route.ts':'public visitor form, no session: only a school\'s secret link opens it, and it only ever adds one waiting request (rate-limited per visitor address and per school, browser origin checked); it reads no school records (scripts/test-visitor-portal.mjs)',
 'webhooks/resend/route.ts':'public webhook verified by signature',
};
const seen=new Set();
for(const entry of fs.readdirSync('app/api',{recursive:true}).filter(n=>n.endsWith('route.ts'))){
 const source=fs.readFileSync('app/api/'+entry,'utf8');
 if(/export.*POST/.test(source)&&!source.includes('const retired')){
  const guarded=source.includes('denyReadOnlyWrite')||source.includes('export const POST=retired');
  const exempt=Object.hasOwn(OWN_PROTECTION,entry.replaceAll('\\','/'));
  assert.ok(guarded||exempt,'Write route without read-only guard or documented protection: '+entry);
  if(exempt){seen.add(entry.replaceAll('\\','/'));assert.ok(!guarded,entry+' is guarded now; remove it from OWN_PROTECTION');}
 }
}
assert.deepEqual([...seen].sort(),Object.keys(OWN_PROTECTION).sort(),'OWN_PROTECTION lists a route that no longer exists');
console.log(`Read-only roles (manager, parent, cafeteria) rejected before any storage/proxy/payload access on all ${files.length} guarded POST routes; admin and deputy keep write access; no e-mail based rules; every write route is guarded or documented.`);
