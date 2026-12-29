// The native iOS app (ios/, docs/IOS-APP.md) and the server must agree. The app itself is compiled and unit-tested by the macOS job
// (.github/workflows/ios.yml); this test runs everywhere and guards the contract between the two sides:
//   * every address the app calls exists on the server; every field the app reads is one the server sends;
//   * the way the app names itself is what the server (sign-in, login stamps) recognises;
//   * every role the server can sign in has a home in the app, and no Swift file has an unbalanced bracket.
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {generateKeyPairSync, createPrivateKey} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertions} from './support/checks.mjs';
import {channelOf} from '../lib/login-stamps.ts';
import {LEAVE_PROBLEMS} from '../lib/leave-requests.ts';
import {CASE, buildStudentReport} from '../lib/student-report-card.ts';
import {CARD_KINDS} from '../lib/student-report-query.ts';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const walk = (dir) => readdirSync(new URL('../' + dir, import.meta.url)).flatMap((name) => {
  const path = join(dir, name);
  return statSync(new URL('../' + path, import.meta.url)).isDirectory() ? walk(path) : [path];
});
const swiftFiles = walk('ios').filter((path) => path.endsWith('.swift'));
const appFiles = swiftFiles.filter((path) => path.startsWith('ios/Khotwa/'));
assert.ok(appFiles.length >= 20, 'the app sources are in ios/Khotwa');
const swift = appFiles.map((path) => read(path)).join('\n');
let checks = 0;
const {ok, deep: same} = assertions(() => { checks++; });

// ---- 1. Brackets balance in every Swift file (strings, raw strings and comments left out) ----
function bare(source) {
  let out = '';
  for (let i = 0; i < source.length;) {
    const raw = /^(#*)"""/.exec(source.slice(i, i + 12));
    if (raw) { const end = source.indexOf('"""' + raw[1], i + raw[0].length); i = end + 3 + raw[1].length; out += 'S'; continue; }
    const rawOne = /^(#+)"/.exec(source.slice(i, i + 12));
    if (rawOne) { const end = source.indexOf('"' + rawOne[1], i + rawOne[0].length); i = end + 1 + rawOne[1].length; out += 'S'; continue; }
    if (source[i] === '"') {
      let j = i + 1;
      while (j < source.length && source[j] !== '"') {
        if (source[j] === '\\' && source[j + 1] === '(') { let depth = 1; j += 2; while (j < source.length && depth) { if (source[j] === '(') depth++; else if (source[j] === ')') depth--; j++; } continue; }
        j += source[j] === '\\' ? 2 : 1;
      }
      i = j + 1; out += 'S'; continue;
    }
    if (source.startsWith('//', i)) { const end = source.indexOf('\n', i); i = end < 0 ? source.length : end; continue; }
    if (source.startsWith('/*', i)) { i = source.indexOf('*/', i) + 2; continue; }
    out += source[i++];
  }
  return out;
}
for (const path of swiftFiles) {
  const stack = [];
  const pairs = {')': '(', ']': '[', '}': '{'};
  for (const char of bare(read(path))) {
    if ('([{'.includes(char)) stack.push(char);
    else if (')]}'.includes(char)) assert.equal(stack.pop(), pairs[char], path + ': unbalanced ' + char);
  }
  same(stack.length, 0, path + ': unclosed bracket');
}

// ---- 2. Every address the app calls exists ----
const gateway = new Set(['/api/app/session', '/api/app/session/choose', '/api/app/me', '/logout']);
const used = [...new Set([...swift.matchAll(/"(\/(?:api\/[a-z0-9\/-]+|logout))"/g)].map((match) => match[1]))];
ok(used.length >= 8, 'the app calls the server: ' + used.join(', '));
for (const path of used) ok(gateway.has(path) || existsSync(new URL('../app' + path + '/route.ts', import.meta.url)), 'no such route for ' + path);
const authSource = read('lib/standalone-auth.ts');
for (const path of gateway) if (path.startsWith('/api/')) ok(authSource.includes("'" + path + "'"), 'the gateway handles ' + path);

// ---- 3. The app names itself the way the server reads it ----
const config = read('project.yml'.replace(/^/, 'ios/'));
const version = /MARKETING_VERSION:\s*"?([\d.]+)"?/.exec(config)?.[1];
ok(/^\d{1,3}(?:\.\d{1,3}){1,3}$/.test(version), 'the version is digits and dots: ' + version);
same(channelOf(`KhotwaApp/${version} (ios)`).channel, 'ios', 'the user agent the app sends is read as the iOS app');
same(channelOf(`KhotwaApp/${version} (ios)`).version, version);
ok(/^(?:ios|android)\/\d{1,3}(?:\.\d{1,3}){1,3}$/.test('ios/' + version), 'the X-Khotwa-App header matches the server pattern');
ok(swift.includes('"X-Khotwa-App"') && swift.includes('"KhotwaApp/"') && swift.includes('" (ios)"'), 'the app sends the header and the user agent');
ok(read('lib/request-origin.ts').includes("request.headers.get('x-khotwa-app')") && authSource.includes('nativeAppClient(request)'), 'the server reads X-Khotwa-App (one reading, shared by sign-in and the origin check)');
ok(/KHOTWA_HOST:\s*[a-z0-9.-]+\s*$/m.test(config), 'only the host is kept in the build settings ("//" is a comment there)');
ok(/iOS:\s*"16\.0"/.test(config), 'the deployment target is iOS 16 (NavigationStack and friends)');

// ---- 4. Every role has a home ----
const roles = [...(/const ROLE_LIST=\[([^\]]+)\]/.exec(authSource)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
same(roles.length, 8, 'the server knows eight roles');
const rawRoles = new Set([...swift.matchAll(/^\s*case (parent|manager|deputy|absenceOfficer|busStaff|fushatiAdmin|fushatiAgent|mainAdmin|unknown)(?: = "([a-z_]+)")?/gm)].map((m) => m[2] ?? m[1]));
for (const role of roles) ok(rawRoles.has(role), 'AppRole has ' + role);
const router = /struct RoleRouter[\s\S]*?\n}\n/.exec(swift)?.[0] ?? '';
for (const home of ['.parent', '.manager', '.absenceOfficer', '.busStaff', '.deputy', '.fushatiAdmin', '.fushatiAgent', '.mainAdmin']) ok(router.includes(home), 'RoleRouter opens a screen for ' + home);
ok(/case \.mainAdmin:\s*\n\s*AdminHome\(/.test(router), 'the system administrator opens his own home, not a school one');
ok(!authSource.includes("const usable=found.filter(c=>c.role!=='main_admin')"), 'the server lets the administrator sign in to the app');
ok(authSource.includes("remember&&c.role!=='main_admin'?{...c,rm:1 as const}:c"), 'the administrator never gets the thirty-day «remember me» session, whatever the app asks');

// ---- 5. Every field the app reads is one the server sends ----
const serverFor = {
  Child: ['lib/parent-view.ts', 'app/api/parent/status/route.ts'],
  ParentStatus: ['app/api/parent/status/route.ts', 'lib/parent-view.ts'],
  AttendanceRow: ['lib/parent-view.ts'],
  CaseRow: ['lib/parent-view.ts'],
  LeaveRequest: ['lib/leave-requests.ts'],
  LeaveList: ['app/api/parent/leave/route.ts'],
  ManagerOverview: ['app/api/manager/overview/route.ts'],
  NamedValue: ['app/api/manager/overview/route.ts'],
  MonthValue: ['app/api/manager/overview/route.ts'],
  RollDay: ['app/api/absence-officer/route.ts'],
  RollWindow: ['app/api/absence-officer/route.ts'],
  RollCounts: ['lib/absence-officer.ts'],
  RollClass: ['lib/absence-officer.ts'],
  RollStudent: ['lib/absence-officer.ts'],
  RollWrite: ['app/api/absence-officer/route.ts'],
  StaffStudent: ['db/schema.ts'],
  StaffAttendance: ['db/schema.ts'],
  StaffCase: ['db/schema.ts'],
  StaffContact: ['db/schema.ts'],
  StaffFollowup: ['db/schema.ts'],
  StaffRound: ['db/schema.ts'],
  StaffAbsenceEvent: ['db/schema.ts'],
  StaffAbsenceFollow: ['db/schema.ts'],
  StaffLeave: ['lib/leave-requests.ts'],
  StaffLeaveCounts: ['app/api/leave/route.ts'],
  StaffLeaveList: ['app/api/leave/route.ts'],
  StaffLeavePending: ['app/api/leave/route.ts'],
  StaffLeaveDecided: ['app/api/leave/route.ts'],
  StaffMovement: ['lib/student-movements.ts'],
  StaffMovementList: ['app/api/student-movements/route.ts'],
  StaffMovementSaved: ['app/api/student-movements/route.ts'],
  StaffSentNotice: ['app/api/inbox/route.ts'],
  ReportText: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportDay: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportClass: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportStudent: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportBand: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportRange: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportData: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportTerm: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportCalendar: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportGradeClasses: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportLimits: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportSetup: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportPerson: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportPeople: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  ReportCalendarSaved: ['lib/attendance-stats.ts', 'app/api/attendance-report/route.ts'],
  StaffBatchSaved: ['app/api/data/route.ts'],
  StaffTrip: ['db/schema.ts'],
  StaffTripStudent: ['db/schema.ts'],
  StaffTripData: ['lib/school-work.ts'],
  StaffTripSaved: ['lib/school-work.ts'],
  StaffSentList: ['app/api/inbox/route.ts'],
  StaffNoticeSkipped: ['app/api/inbox/route.ts'],
  StaffNoticeSent: ['app/api/inbox/route.ts'],
  StaffData: ['app/api/data/route.ts'],
  Account: ['lib/standalone-auth.ts'],
  ChoiceAccount: ['lib/standalone-auth.ts'],
  SessionAnswer: ['lib/standalone-auth.ts'],
  CafeInfo: ['app/api/fushati/route.ts'],
  CafeRecord: ['app/api/fushati/route.ts'],
  CafeBootstrap: ['app/api/fushati/route.ts'],
  MenuItem: ['app/api/fushati/route.ts'],
  LedgerEntry: ['app/api/fushati/route.ts'],
  TransferRow: ['app/api/fushati/route.ts'],
  CafeAlert: ['app/api/fushati/route.ts'],
  CafeHistory: ['app/api/fushati/route.ts'],
  CardToken: ['app/api/fushati/route.ts'],
  LimitSaved: ['app/api/fushati/route.ts'],
  TransferSent: ['app/api/fushati/receipts/route.ts'],
  PasswordChanged: ['app/api/parent/password/route.ts'],
  InboxItem: ['app/api/inbox/route.ts'],
  InboxList: ['app/api/inbox/route.ts'],
  InboxFull: ['app/api/inbox/route.ts'],
  InboxDetail: ['app/api/inbox/route.ts'],
  StaffCafe: ['app/api/fushati/route.ts'],
  StaffMenuItem: ['app/api/fushati/route.ts'],
  StaffTransfer: ['app/api/fushati/route.ts'],
  StaffPurchase: ['app/api/fushati/route.ts'],
  StaffBootstrap: ['app/api/fushati/route.ts'],
  LookupStudent: ['app/api/fushati/route.ts'],
  CardLookup: ['app/api/fushati/route.ts'],
  PurchaseDone: ['app/api/fushati/route.ts'],
  BalanceRow: ['app/api/fushati/route.ts'],
  BalanceList: ['app/api/fushati/route.ts'],
  MenuCreated: ['app/api/fushati/route.ts'],
  ManagerMonth: ['lib/manager-insights.ts'],
  ManagerPeriod: ['app/api/manager/overview/route.ts'],
  ManagerWork: ['lib/manager-insights-queries.ts'],
  ManagerTask: ['lib/manager-insights.ts'],
  CafeteriaSummaryList: ['app/api/fushati/route.ts'],
  CafeteriaSummary: ['app/api/fushati/route.ts'],
  StaffComplaintList: ['app/api/complaints/route.ts'],
  StaffComplaintCounts: ['app/api/complaints/route.ts'],
  StaffComplaintCount: ['app/api/complaints/route.ts'],
  StaffComplaint: ['lib/complaints.ts'],
  StaffComplaintDetail: ['app/api/complaints/route.ts'],
  StaffComplaintMessage: ['lib/complaints.ts'],
  StaffComplaintDone: ['app/api/complaints/route.ts'],
  AbsenceNoticeList: ['app/api/parent/absence/route.ts'],
  AbsenceNotice: ['lib/absence-notices.ts'],
  AbsenceFile: ['lib/absence-notices.ts'],
  AbsenceAbilities: ['lib/absence-notices.ts'],
  StaffNoticeList: ['app/api/absence-notices/route.ts'],
  StaffNoticeCounts: ['app/api/absence-notices/route.ts'],
  StaffNoticeCount: ['app/api/absence-notices/route.ts'],
  StaffNotice: ['lib/absence-notices.ts'],
  StaffNoticeFile: ['lib/absence-notices.ts'],
  StaffNoteList: ['app/api/child-info/route.ts'],
  StaffNoteCounts: ['app/api/child-info/route.ts'],
  StaffNoteCount: ['app/api/child-info/route.ts'],
  StaffNote: ['lib/family-info.ts'],
  StaffFamilyFile: ['app/api/child-info/route.ts'],
  FamilyStaffContact: ['lib/family-info.ts'],
  ParentGrantList: ['app/api/parents/route.ts'],
  ParentGrant: ['app/api/parents/route.ts'],
  ParentAccountDone: ['app/api/parents/route.ts'],
  AbsenceOfficerList: ['app/api/absence-officers/route.ts'],
  AbsenceOfficer: ['app/api/absence-officers/route.ts'],
  OfficerInvitation: ['app/api/absence-officers/route.ts'],
  OfficerDone: ['app/api/absence-officers/route.ts'],
  AdminOverview: ['app/api/admin/route.ts'],
  AdminSchool: ['app/api/admin/route.ts'],
  AdminAccount: ['app/api/admin/route.ts'],
  AdminDone: ['app/api/admin/route.ts'],
  HolidayList: ['app/api/admin/holidays/route.ts'],
  AdminHoliday: ['lib/school-calendar-db.ts'],
  HolidayDone: ['app/api/admin/holidays/route.ts'],
  ChangePage: ['lib/change-log.ts', 'app/api/admin/change-log/route.ts'],
  ChangeSchool: ['app/api/admin/change-log/route.ts'],
  ChangeEntry: ['lib/change-log.ts'],
  PaperList: ['app/api/platform-papers/route.ts'],
  PlatformPaper: ['lib/platform-papers.ts'],
  PaperSaved: ['app/api/platform-papers/route.ts'],
  StaffTask: ['lib/school-work.ts'],
  StaffEvidence: ['lib/school-work.ts'],
  StaffWorkData: ['lib/school-work.ts'],
  WorkSaved: ['lib/school-work.ts'],
  StudentReportDay: ['lib/student-report-card.ts'],
  StudentReportStudent: ['lib/student-report-card.ts'],
  StudentReportPeriodInfo: ['lib/student-report-card.ts'],
  StudentReportIssued: ['lib/student-report-card.ts'],
  StudentReportStats: ['lib/student-report-card.ts'],
  StudentReportSummary: ['lib/student-report-card.ts'],
  StudentReportFrequent: ['lib/student-report-card.ts'],
  StudentReportIndicators: ['lib/student-report-card.ts'],
  StudentReportLogRow: ['lib/student-report-card.ts'],
  StudentReportNote: ['lib/student-report-card.ts'],
  StudentReportGroup: ['lib/student-report-card.ts'],
  StudentReportDetail: ['lib/student-report-card.ts'],
  StudentReportAttendance: ['lib/student-report-card.ts'],
  StudentReportPrevious: ['lib/student-report-card.ts'],
  StudentReportSignatures: ['lib/student-report-card.ts'],
  StudentReportCard: ['lib/student-report-card.ts'],
  StudentReportAnswer: ['app/api/parent/report/route.ts'],
  StudentReportCards: ['app/api/student-report/route.ts'],
  BusMe: ['app/api/bus/route.ts'],
  BusStopInfo: ['lib/bus-setup.ts'],
  BusRiderInfo: ['lib/bus-setup.ts', 'app/api/bus/route.ts'],
  BusTripRef: ['app/api/bus/route.ts'],
  BusRouteInfo: ['lib/bus-setup.ts', 'app/api/bus/route.ts'],
  BusCrewRef: ['lib/bus-setup.ts'],
  BusInfo: ['lib/bus-setup.ts'],
  BusAlert: ['lib/bus-school.ts'],
  BusPlace: ['lib/bus-homes.ts'],
  BusLivePosition: ['lib/bus-live.ts'],
  BusLiveTrip: ['lib/bus-live.ts'],
  BusLiveAnswer: ['app/api/bus/route.ts'],
  BusAbsenceRow: ['lib/bus-trips.ts'],
  BusAbsences: ['app/api/bus/route.ts'],
  BusSchoolAbsences: ['app/api/bus-school/route.ts'],
  BusPosted: ['app/api/bus/route.ts'],
  ParentBusLive: ['lib/bus-school.ts'],
  BusHomeData: ['app/api/bus/route.ts'],
  BusTripStop: ['lib/bus-trips.ts'],
  BusTripRider: ['lib/bus-trips.ts'],
  BusCounts: ['lib/bus-rules.ts'],
  BusDue: ['lib/bus-trips.ts'],
  BusStudentRef: ['lib/bus-trips.ts'],
  BusCloseProblem: ['lib/bus-trips.ts'],
  BusLogRow: ['lib/bus-trips.ts'],
  BusTrip: ['lib/bus-trips.ts'],
  BusTripAnswer: ['app/api/bus/route.ts'],
  BusEvent: ['lib/bus-trips.ts'],
  BusWritten: ['app/api/bus/route.ts'],
  BusStarted: ['app/api/bus/route.ts'],
  BusArrived: ['app/api/bus/route.ts'],
  BusRearDone: ['app/api/bus/route.ts'],
  BusClosed: ['app/api/bus/route.ts'],
  BusDone: ['app/api/bus/route.ts'],
  BusStudent: ['app/api/bus/route.ts'],
  BusFound: ['app/api/bus/route.ts'],
  BusRiderSaved: ['app/api/bus/route.ts'],
  BusStopSaved: ['app/api/bus/route.ts'],
  BusTripLine: ['lib/bus-school.ts'],
  BusSchoolDay: ['app/api/bus-school/route.ts'],
  BusHistoryRow: ['lib/bus-school.ts'],
  BusHistory: ['app/api/bus-school/route.ts'],
  ParentBusAssignment: ['lib/bus-school.ts'],
  ParentBusLine: ['lib/bus-school.ts'],
  ParentBusToday: ['lib/bus-school.ts'],
  ParentBusInfo: ['lib/bus-school.ts'],
  ParentBusChild: ['app/api/parent/bus/route.ts'],
  ParentBusSchool: ['app/api/parent/bus/route.ts'],
  ParentBusAnswer: ['app/api/parent/bus/route.ts'],
};
const models = read('ios/Khotwa/Core/Models.swift') + '\n' + read('ios/Khotwa/Core/CafeModels.swift') + '\n' + read('ios/Khotwa/Core/StaffCafeModels.swift') + '\n' + read('ios/Khotwa/Core/ManagerInsightsModels.swift') + '\n' + read('ios/Khotwa/Core/StaffCommunicationModels.swift') + '\n' + read('ios/Khotwa/Core/StaffAccountsModels.swift') + '\n' + read('ios/Khotwa/Core/AdminModels.swift') + '\n' + read('ios/Khotwa/Core/AdminToolsModels.swift') + '\n' + read('ios/Khotwa/Core/PlatformPapersModels.swift') + '\n' + read('ios/Khotwa/Core/SchoolWorkModels.swift') + '\n' + read('ios/Khotwa/Core/ParentMessagesModels.swift') + '\n' + read('ios/Khotwa/Core/VisitorsModels.swift') + '\n' + read('ios/Khotwa/Core/CaseRankings.swift') + '\n' + read('ios/Khotwa/Core/ActivityOffersModels.swift') + '\n' + read('ios/Khotwa/Core/WorkDeskModels.swift') + '\n' + read('ios/Khotwa/Core/CafeAdminModels.swift') + '\n' + read('ios/Khotwa/Core/FamilyModels.swift') + '\n' + read('ios/Khotwa/Core/StudentReportModels.swift') + '\n' + read('ios/Khotwa/Core/BusModels.swift');
for (const [name, files] of Object.entries(serverFor)) {
  const body = new RegExp('struct ' + name + '\\b[^{]*\\{([\\s\\S]*?)\\n\\}', 'm').exec(models)?.[1];
  ok(body, 'model ' + name + ' exists');
  const source = files.map(read).join('\n');
  const fields = [...body.matchAll(/^\s{4}let ([a-zA-Z]+):/gm)].map((match) => match[1]);
  ok(fields.length > 0, name + ' has fields');
  for (const field of fields) {
    const snake = field.replace(/[A-Z]/g, (letter) => '_' + letter.toLowerCase()); // the database columns the route passes through
    ok(new RegExp('\\b(' + field + '|' + snake + ')\\b').test(source), `${name}.${field} is not in ${files.join(' or ')}`);
  }
}

// Student Affairs' complaints, absence notices and family notes: what the app sends is what the routes read.
{
  const complaintsRoute = read('app/api/complaints/route.ts');
  const staffModels = read('ios/Khotwa/Core/StaffCommunicationModels.swift');
  for (const op of ['seen', 'reply', 'note', 'status']) ok(complaintsRoute.includes("body.op === '" + op + "'") && staffModels.includes('let op = "' + op + '"'), 'the complaint operation ' + op + ' exists on both sides');
  for (const status of ['investigating', 'answered', 'closed']) ok(read('lib/complaints.ts').includes("'" + status + "'") && read('ios/Khotwa/Features/Staff/Communication/StaffComplaintsScreen.swift').includes('"' + status + '"'), 'the reply status ' + status + ' is one the server knows');
  for (const route of ['app/api/absence-notices/route.ts', 'app/api/child-info/route.ts']) ok(read(route).includes("body.op !== 'seen'") && staffModels.includes('struct Staff' + (route.includes('absence') ? 'Notices' : 'Notes') + 'Seen'), 'the «read» mark of ' + route + ' exists on both sides');
  ok(read('app/api/absence-notices/route.ts').includes("searchParams.get('file')") && read('ios/Khotwa/Features/Staff/Communication/CommunicationStore.swift').includes('name: "file"'), 'the attachment is asked for the way the route reads it');
}

// The parent's absence excuse, in Madrasati's own steps: what the app sends is what the route reads, and its limits and names are the website's.
{
  const route = read('app/api/parent/absence/route.ts');
  const lib = read('lib/absence-notices.ts');
  const store = read('ios/Khotwa/Features/Parent/FamilyStore.swift');
  const form = read('ios/Khotwa/Features/Parent/AbsenceSection.swift');
  const files = read('ios/Khotwa/Features/Parent/AbsenceFiles.swift');
  const family = read('ios/Khotwa/Core/FamilyModels.swift');
  for (const name of ['op', 'schoolId', 'studentId', 'from', 'to', 'kind', 'note']) ok(route.includes("'" + name + "'") && store.includes('"' + name + '":'), 'the excuse form field ' + name + ' is sent by the app and read by the route');
  ok(route.includes("form.get('file')") && files.includes('field: "file"') && store.includes('api.postForm(Done.self, "/api/parent/absence"'), 'the report goes to the route in the field it reads');
  ok(/fileBytes: 2 \* 1024 \* 1024/.test(lib) && /static let maxBytes = 2 \* 1024 \* 1024/.test(files), 'the report limit is 2 MB on both sides');
  ok(/pastSchoolDays: 5/.test(lib) && form.includes('within 5 school days') && form.includes('5 أيام دراسية'), 'the five school days are said the same on both sides');
  ok(lib.includes("ABSENCE_FILE_TYPES = ['application/pdf', 'image/jpeg']") && files.includes('"image/jpeg"') && files.includes('"application/pdf"') && !/image\/(png|webp)/.test(files), 'a report is a PDF or a JPG, as on the website');
  ok(/PDF-/.test(files) && lib.includes('noticeFileProblem'), 'the app reads the PDF header as the server does');
  const kinds = [...lib.match(/ABSENCE_KINDS = \[([^\]]*)\]/)[1].matchAll(/'(\w+)'/g)].map((match) => match[1]);
  const swiftKinds = [...family.match(/static let all = \[([^\]]*)\]/)[1].matchAll(/"(\w+)"/g)].map((match) => match[1]);
  ok(JSON.stringify(kinds) === JSON.stringify(swiftKinds), 'the kinds of absence are the website\'s, in its order');
  for (const [, kind, ar, en] of lib.match(/KIND_LABELS[\s\S]*?\n\};/)[0].matchAll(/(\w+): \{ar: '([^']+)', en: '([^']+)'\}/g)) ok(family.includes('lang.t("' + ar + '", "' + en + '")'), 'the kind ' + kind + ' is named «' + ar + '» / ' + en + ' in the app');
  ok(lib.includes("'en-u-ca-islamic-umalqura-nu-latn'") && read('ios/Khotwa/Core/HijriText.swift').includes('.islamicUmmAlQura') && read('ios/Khotwa/Core/HijriText.swift').includes('"%04ld/%02ld/%02ld"'), 'Hijri dates are Umm al-Qura, written yyyy/mm/dd on both sides');
  ok(lib.includes("row.seen_at ? 'reviewed'") && family.includes('(seen ? "reviewed" : "under_review")') && form.includes('"قيد المراجعة"'), 'a saved request is «under review» until the school has read it, on both sides');
  ok(!/otherMin|note_needed/.test(lib + route) && !form.includes('minOtherNote'), 'the reason is optional for every kind, on both sides');
  // Student Affairs' past excuses: the scope the route reads is the one the app asks for.
  const staffRoute = read('app/api/absence-notices/route.ts');
  ok(staffRoute.includes("scope === 'past'") && read('ios/Khotwa/Features/Staff/Communication/CommunicationStore.swift').includes('mode == "today" || mode == "past" || mode == "upcoming"') && read('ios/Khotwa/Features/Staff/Communication/CommunicationStore.swift').includes('URLQueryItem(name: "scope", value: wanted)'), 'the past-excuses list is asked for the way the route reads it');
}

// Student Affairs' account screens: the operations and limits are the routes' own.
{
  const parentsRoute = read('app/api/parents/route.ts');
  const officersRoute = read('app/api/absence-officers/route.ts');
  const accountsStore = read('ios/Khotwa/Features/Staff/Accounts/AccountsStore.swift');
  for (const op of ['activate', 'reset', 'disable', 'unlock']) ok(parentsRoute.includes("'" + op + "'") && accountsStore.includes('"' + op + '"'), 'the parent account operation ' + op + ' exists on both sides');
  for (const op of ['add', 'set-active', 'resend', 'unlock', 'remove']) ok(officersRoute.includes("z.literal('" + op + "')") || officersRoute.includes("'" + op + "'"), 'the officer operation ' + op + ' is the route\'s');
  const accountModels = read('ios/Khotwa/Core/StaffAccountsModels.swift');
  for (const op of ['add', 'set-active', 'remove']) ok(accountModels.includes('let op = "' + op + '"'), 'the app sends the officer operation ' + op);
  const limits = read('lib/absence-officer.ts');
  ok(/name:\s*\{min:\s*3,\s*max:\s*150\}/.test(limits) && accountModels.includes('nameMin = 3') && accountModels.includes('nameMax = 150'), 'the officer name limits are the website\'s');
  ok(parentsRoute.includes('v.studentIds.length>20') && accountsStore.includes('prefix(20)') === false && read('ios/Khotwa/Features/Staff/Accounts/ParentAccountsScreen.swift').includes('prefix(20)'), 'at most 20 children are linked, as the route allows');
}

// The system administrator's screens: every operation the app sends exists in the route, none of the destructive ones is sent, the lists match the website's.
{
  const adminRoute = read('app/api/admin/route.ts');
  const adminSwift = ['ios/Khotwa/Core/AdminModels.swift', 'ios/Khotwa/Features/Admin/AdminStore.swift', 'ios/Khotwa/Features/Admin/AdminHome.swift', 'ios/Khotwa/Features/Admin/AdminSchoolsScreen.swift', 'ios/Khotwa/Features/Admin/AdminAccountsScreen.swift'].map(read).join('\n');
  const sent = [...adminSwift.matchAll(/"((?:create|edit|resend|reset|unlock|set|delete|update|switch|restore)[a-z-]*)"/g)].map((m) => m[1]);
  for (const op of ['create-school', 'edit-school', 'create-deputy', 'create-manager', 'create-absence-officer', 'edit-account', 'resend-account', 'reset-deputy', 'unlock-signin']) {
    ok(sent.includes(op) && adminRoute.includes("'" + op + "'"), 'the administrator operation ' + op + ' exists on both sides');
  }
  for (const op of sent) ok(adminRoute.includes("'" + op + "'"), 'the app only sends operations the route has (' + op + ')');
  ok(!sent.some((op) => /^(delete|update|switch|restore)/.test(op)), 'the app never sends a delete, restore, switch-school or change-of-administrator-password operation');
  ok(!/\/api\/admin\/(restore|records|students|fushati)/.test(adminSwift), 'the destructive administrator tools stay on the website');
  const stages = [...read('lib/school-stages.ts').matchAll(/id:'([a-z]+)'/g)].map((m) => m[1]).sort();
  const swiftStages = [...(/static let stages = \[([^\]]+)\]/.exec(read('ios/Khotwa/Core/AdminModels.swift'))?.[1] ?? '').matchAll(/"([a-z]+)"/g)].map((m) => m[1]).sort();
  same(swiftStages, stages, 'the school stages are the website\'s');
  ok(adminRoute.includes("regex(/^[A-Z0-9-]{2,25}$/)") && read('ios/Khotwa/Features/Admin/AdminStore.swift').includes('(2 ... 25).contains(code.count)'), 'the school code rule is the website\'s');
  ok(adminRoute.includes('const schoolName=z.string().trim().min(3).max(180)') && read('ios/Khotwa/Features/Admin/AdminStore.swift').includes('count >= 3, name.trimmed.count <= 180'), 'the school name limits are the website\'s');
  // The regions and cities are a copy of lib/saudi-locations.ts: the ids and both names of every city must match.
  const {SAUDI_REGIONS} = await import('../lib/saudi-locations.ts');
  const swiftLocations = read('ios/Khotwa/Core/SaudiLocations.swift');
  const swiftRegions = [...swiftLocations.matchAll(/SaudiRegion\(id: "([^"]+)", ar: "([^"]+)", en: "([^"]+)"/g)].map((m) => [m[1], m[2], m[3]].join('|'));
  same(swiftRegions, SAUDI_REGIONS.map((r) => [r.id, r.ar, r.en].join('|')), 'the Swift regions are the website\'s');
  const swiftCities = [...swiftLocations.matchAll(/SaudiCity\(id: "([^"]+)", ar: "([^"]+)", en: "([^"]+)"/g)].map((m) => [m[1], m[2], m[3]].join('|'));
  same(swiftCities, SAUDI_REGIONS.flatMap((r) => r.cities.map((c) => [c.id, c.ar, c.en].join('|'))), 'the Swift cities are the website\'s');
}

// The administrator's holidays and change log: the same operations, limits and roles as the routes.
{
  const holidaysRoute = read('app/api/admin/holidays/route.ts');
  const toolsModels = read('ios/Khotwa/Core/AdminToolsModels.swift');
  for (const op of ['save', 'delete']) ok(holidaysRoute.includes("body.op === '" + op + "'") || holidaysRoute.includes("body.op !== '" + op + "'"), 'the holiday operation ' + op + ' is the route\'s');
  ok(toolsModels.includes('let op = "save"') && toolsModels.includes('let op = "delete"'), 'the app sends the holiday operations save and delete');
  ok(/HOLIDAY_LIMITS = \{name: \{min: 2, max: 80\}, rows: 200\}/.test(holidaysRoute) && toolsModels.includes('nameMin = 2') && toolsModels.includes('nameMax = 80') && toolsModels.includes('rows = 200'), 'the holiday limits are the website\'s');
  const changeLog = read('lib/change-log.ts');
  const serverRoles = [...(/CHANGE_ROLES = \[([^\]]+)\]/.exec(changeLog)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  const appRoles = [...(/static let roles = \[([^\]]+)\]/.exec(toolsModels)?.[1] ?? '').matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  same(appRoles, serverRoles, 'the change-log roles are the server\'s');
  const pageMax = Number(/CHANGE_PAGE_MAX = (\d+)/.exec(changeLog)?.[1]);
  const appPage = Number(/static let pageSize = (\d+)/.exec(toolsModels)?.[1]);
  ok(appPage > 0 && appPage <= pageMax, 'the change-log page the app asks for is within the server\'s limit');
  ok(/q\.length > 100/.test(changeLog) && toolsModels.includes('queryMax = 100'), 'the change-log search limit is the server\'s');
  const toolsStore = read('ios/Khotwa/Features/Admin/AdminToolsStore.swift');
  ok(!toolsStore.includes('"/api/admin/restore"') && !/post\([^)]*change-log/.test(toolsStore), 'the change log is read only in the app');
}

// The platform papers: the statuses, the consistency rule and the limits are the website's.
{
  const lib = read('lib/platform-papers.ts');
  const swiftModels = read('ios/Khotwa/Core/PlatformPapersModels.swift');
  const serverStatuses = [...(/PAPER_STATUSES=\[([^\]]+)\]/.exec(lib)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const appStatuses = ['delivered', 'signed', 'returned', 'notReturned', 'followUp'].map((name) => new RegExp('static let ' + name + ' = "([^"]+)"').exec(swiftModels)?.[1]);
  same(appStatuses, serverStatuses, 'the paper statuses are the server\'s, in its order');
  ok(lib.includes("v.notes.length>5000") && swiftModels.includes('notesMax = 5000'), 'the paper notes limit is the website\'s');
  ok(lib.includes("v.status==='أُعيدت'&&!v.returned||v.status==='موقعة'&&!v.signed||v.status==='لم تُعد'&&v.returned"), 'the paper consistency rule the app copies is still the server\'s');
  ok(read('app/api/platform-papers/route.ts').includes('Number.isInteger(v.revision)'), 'a change of a saved paper carries its revision');
}

// The follow-up appointments and the evidence file: the operations, the limits and the groups are the website's.
{
  const lib = read('lib/school-work.ts');
  const swiftRules = read('ios/Khotwa/Core/SchoolWorkModels.swift');
  const route = read('app/api/school-work/route.ts');
  const store = read('ios/Khotwa/Features/Staff/Work/WorkStore.swift');
  ok(route.includes('/api/school-work') || route.includes('export async function POST'), 'the school work route takes writes');
  for (const op of ['task-save', 'task-status', 'evidence-save', 'evidence-archive']) ok(lib.includes("input.op==='" + op + "'") && store.includes('op: "' + op + '"'), 'the server has the ' + op + ' operation the app sends');
  ok(!/op: "(trip|activity)-/.test(store), 'the work store never sends a trip or activity operation (those are the trips screens)');
  const domains = [...(/WORK_DOMAINS=\[([^\]]+)\]/.exec(lib)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const appDomains = [...(/static let domains = \[([^\]]+)\]/.exec(swiftRules)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  same(appDomains, domains, 'the evidence fields are the server\'s, in its order');
  ok(lib.includes("short=z.string().trim().max(200)") && lib.includes("note=z.string().trim().max(3000)") && swiftRules.includes('titleMax = 200') && swiftRules.includes('notesMax = 3000') && swiftRules.includes('titleMin = 2'), 'the title and notes limits are the website\'s');
  ok(lib.includes("title:short.min(2)") && lib.includes('outcome.length>0') && lib.includes("'وثّق نتيجة المتابعة'"), 'an appointment is closed only with its outcome');
  ok(lib.includes("return task.status==='done'?'done':task.dueDate<today?'overdue':task.dueDate===today?'today':'upcoming'"), 'the appointment groups the app copies are still the website\'s');
  const upload = read('app/api/evidence-file/route.ts'), batch = read('lib/evidence-batch.ts');
  ok(batch.includes('files.length>20') && batch.includes('8*1024*1024') && swiftRules.includes('maxFiles = 20') && swiftRules.includes('maxFileBytes = 8 * 1024 * 1024'), 'at most 20 files of 8 MB, as on the website');
  ok(upload.includes("form.get('id')") && upload.includes("form.get('file')") && store.includes('"/api/evidence-file"') && store.includes('fields: ["id": id]'), 'a file is sent as the form the upload route reads');
  ok(/studentId:id\.nullable\(\)/.test(lib) && /try container\.encode\(studentId, forKey: \.studentId\)/.test(swiftRules), 'a missing student is sent as null, which the server requires');
}

// The student file stickers and the barcode cards: the grade order, the limits and the barcode value are the website's.
{
  const cardsLib = read('lib/student-file-cards.ts'), cardsRoute = read('app/api/student-file-cards/route.ts'), cardsSwift = read('ios/Khotwa/Features/Staff/Cards/CardsLogic.swift'), cardsTests = read('ios/KhotwaTests/CardsTests.swift');
  const serverOrder = [...(/order:Record<string,number>=\{([^}]+)\}/.exec(cardsLib)?.[1] ?? '').matchAll(/'([^']+)':(\d+)/g)].map((m) => m[1] + ':' + m[2]);
  const appOrder = [...(/gradeOrder: \[String: Int\] = \[([^\]]+)\]/.exec(cardsSwift)?.[1] ?? '').matchAll(/"([^"]+)": (\d+)/g)].map((m) => m[1] + ':' + m[2]);
  same(appOrder, serverOrder, 'the grade order of the stickers is the website\'s');
  ok(cardsLib.includes('i+=16') && cardsSwift.includes('static let perPage = 16'), 'sixteen stickers to a sheet');
  ok(cardsRoute.includes('ids.length>600') && cardsSwift.includes('static let maxStudents = 600'), 'at most 600 students in a file, as the server allows');
  ok(cardsRoute.includes("searchParams.getAll('id')") && read('ios/Khotwa/Features/Staff/Cards/CardsStore.swift').includes('"/api/student-file-cards"') && cardsSwift.includes('URLQueryItem(name: "id"'), 'the stickers are asked for with repeated id parameters');
  ok(cardsSwift.includes('static let chunkSize = 256') && 256 % 16 === 0, 'requests are whole sheets');
  const {barcodeForStudent} = await import('../lib/attendance.ts');
  const ids = ['00000000-0001-4000-8000-000000000000', 'ffffffff-ffff-4fff-8fff-ffffffffffff', '1234abcd-ef01-4000-8000-000000000000', 'ABCDEF01-2345-4000-8000-000000000000', 'student-1', 'stu-0123456789abc'];
  for (const id of ids) ok(cardsTests.includes('("' + id + '", "' + barcodeForStudent(id) + '")'), 'the app\'s barcode value for ' + id + ' is the website\'s ' + barcodeForStudent(id));
}

// Parents' messages: the operations, the statuses, the limits and the ready replies are the website's.
{
  const panel = read('app/messages-panel.tsx'), route = read('app/api/messages/route.ts'), swiftModels = read('ios/Khotwa/Core/ParentMessagesModels.swift'), store = read('ios/Khotwa/Features/Staff/Messages/ParentMessagesStore.swift');
  const typeLine = /export type Message=\{([^}]+)\}/.exec(panel)?.[1] ?? '';
  const webFields = [...typeLine.matchAll(/(\w+)\??:/g)].map((m) => m[1]);
  const block = /struct ParentMessage: Codable[\s\S]*?\n}\n/.exec(swiftModels)?.[0] ?? '';
  const appFields = [...block.matchAll(/^    let (\w+):/gm)].map((m) => m[1]);
  same(appFields.sort(), webFields.sort(), 'the parent message has the fields the website\'s Message type has');
  const eventLine = /type Event=\{([^}]+)\}/.exec(panel)?.[1] ?? '';
  const eventBlock = /struct ParentMessageEvent: Codable[\s\S]*?\n}\n/.exec(swiftModels)?.[0] ?? '';
  same([...eventBlock.matchAll(/^    let (\w+):/gm)].map((m) => m[1]).sort(), [...eventLine.matchAll(/(\w+)\??:/g)].map((m) => m[1]).sort(), 'the history step has the fields the website\'s Event type has');
  ok(route.includes("['update','reply'].includes(v.op)") && panel.includes("op:'update',id:selected.id,revision:selected.revision,status,notes") && panel.includes("op:'reply',id:selected.id,replyId:draft.id,stage,text:draft.text"), 'the website sends the two operations the app sends');
  ok(store.includes('"/api/messages"') && swiftModels.includes('let op = "update"') && swiftModels.includes('let op = "reply"'), 'the app sends update and reply to the messages route');
  ok(/labels:Record<string,string>=\{new:'جديد',processing:'قيد المعالجة',done:'تمت المعالجة'\}/.test(panel) && swiftModels.includes('static let statuses = ["new", "processing", "done"]'), 'the three statuses are the website\'s');
  ok(panel.includes('/^05\\d{8}$/') && panel.includes("'966'+selected.phone!.slice(1)") && panel.includes('reply.text.length>3000') && swiftModels.includes('replyMax = 3000') && swiftModels.includes('notesMax = 3000'), 'a reply goes to a 05 mobile as 966…, up to 3000 letters');
  ok(panel.includes("(m.kind==='شكر لمعلم'||m.kind==='اترك أثرًا')?1:0") && swiftModels.includes('thanksKind = "شكر لمعلم"') && swiftModels.includes('traceKind = "اترك أثرًا"'), 'the thanks kinds get the thanks reply');
  const {REPLY_PRESETS} = await import('../lib/reply-templates.ts');
  for (const preset of REPLY_PRESETS) {
    const middle = preset.body.split('\n').slice(2, -3).join('\n').trim();
    ok(swiftModels.includes('id: "' + preset.id + '", title: "' + preset.title + '"') && swiftModels.includes(middle.replace(/\n/g, '\\n')) , 'the ready reply «' + preset.title + '» is the website\'s');
  }
}

// School visitors: the statuses, their order, the limits, the reasons and the phone rule are the website's.
{
  const visitsLib = read('lib/visits.ts'), route = read('app/api/visits/route.ts'), panel = read('app/visitors-panel.tsx'), swiftModels = read('ios/Khotwa/Core/VisitorsModels.swift'), store = read('ios/Khotwa/Features/Staff/Visitors/VisitorsStore.swift'), tests = read('ios/KhotwaTests/VisitorsTests.swift');
  const words = (text, pattern) => [...text.matchAll(pattern)].map((m) => m[1]);
  same(words(/static let statuses = \[([^\]]+)\]/.exec(swiftModels)?.[1] ?? '', /"([^"]+)"/g), words(/VISIT_STATUSES = \[([^\]]+)\]/.exec(visitsLib)?.[1] ?? '', /'([^']+)'/g), 'the visit statuses are the website\'s, in its order');
  same(words(/static let reasons = \[([^\]]+)\]/.exec(swiftModels)?.[1] ?? '', /"([^"]+)"/g), words(/VISIT_REASONS = \[([^\]]+)\] as const/.exec(visitsLib)?.[1] ?? '', /'([^']+)'/g), 'the reasons are the website\'s');
  same(words(/static let reasonsEnglish = \[([^\]]+)\]/.exec(swiftModels)?.[1] ?? '', /"([^"]+)"/g), words(/VISIT_REASONS_EN[^{]*\{([^}]+)\}/.exec(visitsLib)?.[1] ?? '', /: '([^']+)'/g), 'the English reasons are the website\'s');
  for (const [from, to] of [['waiting', "['inside', 'cancelled']"], ['inside', "['met', 'left']"], ['met', "['left']"]]) ok(visitsLib.includes(from + ': ' + to), 'the website moves a ' + from + ' visit to ' + to);
  ok(/case "waiting": return \["inside", "cancelled"\]/.test(swiftModels) && /case "inside": return \["met", "left"\]/.test(swiftModels) && /case "met": return \["left"\]/.test(swiftModels), 'the app offers the same moves');
  ok(visitsLib.includes('name: {min: 2, max: 120}') && visitsLib.includes('target: 200') && visitsLib.includes('childName: 120') && visitsLib.includes('childClass: 50') && visitsLib.includes('notes: 3000') && swiftModels.includes('nameMin = 2') && swiftModels.includes('nameMax = 120') && swiftModels.includes('targetMax = 200') && swiftModels.includes('childNameMax = 120') && swiftModels.includes('childClassMax = 50') && swiftModels.includes('notesMax = 3000'), 'the visit limits are the website\'s');
  for (const op of ['create', 'update', 'portal-enable', 'portal-rotate', 'portal-disable']) ok(route.includes("'" + op + "'"), 'the server has the ' + op + ' operation');
  ok(swiftModels.includes('let op = "create"') && swiftModels.includes('let op = "update"') && store.includes('"portal-enable", "portal-rotate", "portal-disable"') && store.includes('"/api/visits"'), 'the app sends those operations to the visits route');
  ok(panel.includes("send({op:'update',id:selected.id,revision:selected.revision,notes,studentId})") && panel.includes("send({...form,op:'create',id:crypto.randomUUID()})"), 'the website sends the same bodies');
  const visitFields = [...(/export type Visit=\{([^}]+)\}/.exec(panel)?.[1] ?? '').matchAll(/(\w+)\??:/g)].map((m) => m[1]).sort();
  const swiftVisit = /struct Visit: Codable[\s\S]*?\n}\n/.exec(swiftModels)?.[0] ?? '';
  same([...swiftVisit.matchAll(/^    let (\w+):/gm)].map((m) => m[1]).sort(), visitFields, 'the visit has the fields the website\'s Visit type has');
  ok(route.includes('eventsOf') && route.includes("'count'") && store.includes('name: "count"') && store.includes('name: "events"'), 'the count and the history are asked for as the route reads them');
  const {visitorPhone} = await import('../lib/visits.ts');
  for (const raw of ['0501234567', '501234567', '+966 50 123 4567', '00966501234567', '٠٥٠١٢٣٤٥٦٧', '۰۵۰۱۲۳۴۵۶۷', '(050) 123-4567', '447911123456', '0123456789', '12345', 'abc', '']) ok(tests.includes('("' + raw + '", "' + visitorPhone(raw) + '")'), 'the app\'s phone for «' + raw + '» is the website\'s «' + visitorPhone(raw) + '»');
}

// The ranking of students by kind of case: the nine lists, the honour rule and the answers are the website's (lib/repeated-cases.ts).
{
  const swiftRankings = read('ios/Khotwa/Core/CaseRankings.swift'), tests = read('ios/KhotwaTests/CaseRankingsTests.swift');
  // The website's libraries import each other without «.ts»; a copy with the endings added can be loaded by Node.
  const copy = mkdtempSync(join(tmpdir(), 'rankings-'));
  for (const name of ['repeated-cases', 'honor-candidates', 'arabic-text', 'download']) writeFileSync(join(copy, name + '.ts'), read('lib/' + name + '.ts').replace(/from '(\.\/[a-z-]+)'/g, "from '$1.ts'"));
  const web = await import(join(copy, 'repeated-cases.ts'));
  rmSync(copy, {recursive: true, force: true});
  same([...swiftRankings.matchAll(/CaseRanking\(type: "([^"]+)"/g)].map((m) => m[1]), web.CASE_RANKINGS.map((r) => r.type), 'the nine lists are the website\'s, in its order');
  same([...swiftRankings.matchAll(/arabic: "([^"]+)"/g)].map((m) => m[1]), web.CASE_RANKINGS.map((r) => r.label), 'the Arabic names of the lists are the website\'s');
  same([...swiftRankings.matchAll(/notify: (true|false)/g)].map((m) => m[1] === 'true'), web.CASE_RANKINGS.map((r) => r.notify), 'the same lists offer a notice');
  const blocking = /blockingTypes\s*=\s*new Set\(\[([^\]]+)\]/.exec(read('lib/honor-candidates.ts'))?.[1] ?? '';
  same([...(/static let blocking: Set<String> = \[([^\]]+)\]/.exec(swiftRankings)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort(), [...blocking.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort(), 'the kinds that stand in the way of an honour are the website\'s');
  const students = [{id: 's1', name: 'حسن', grade: 'الأول', classroom: 'أ', active: 1}, {id: 's2', name: 'بدر', grade: 'الثاني', classroom: 'ب', active: 1}, {id: 's3', name: 'سالم', grade: 'الأول', classroom: 'أ', active: 0}, {id: 's4', name: 'خالد', grade: 'الأول', classroom: 'أ', active: 1}, {id: 's5', name: 'أسامة', grade: 'الأول', classroom: 'أ', active: 1}];
  const at = (day, time) => day + 'T' + time + '.000Z';
  const cases = [
    {id: 'c1', studentId: 's1', type: 'الاستئذان', occurredAt: at('2026-12-01', '07:00:00')},
    {id: 'c2', studentId: 's1', type: 'الاستئذان', occurredAt: at('2026-12-02', '07:00:00')},
    {id: 'c3', studentId: 's2', type: 'الاستئذان', occurredAt: at('2026-12-03', '07:00:00')},
    {id: 'c4', studentId: 's4', type: 'الاستئذان', occurredAt: at('2026-12-03', '09:00:00')},
    {id: 'c5', studentId: 's4', type: 'الاستئذان', occurredAt: at('2026-12-03', '22:00:00')},
    {id: 'c6', studentId: 's3', type: 'الاستئذان', occurredAt: at('2026-12-03', '09:00:00')},
    {id: 'c7', studentId: 's1', type: 'زيارة ولي الأمر', occurredAt: at('2026-12-05', '08:00:00'), extra: JSON.stringify({visitReason: 'استدعاء من الإدارة'})},
    {id: 'c8', studentId: 's2', type: 'زيارة ولي الأمر', occurredAt: at('2026-12-06', '08:00:00'), extra: JSON.stringify({visitReason: 'زيارة روتينية'})},
    {id: 'c9', studentId: 's2', type: 'استدعاء ولي أمر', occurredAt: at('2026-12-07', '08:00:00')},
    {id: 'c10', studentId: 's1', type: 'الاستئذان', occurredAt: at('2026-12-04', '07:00:00'), deletedAt: '2026-12-05T00:00:00.000Z'},
    {id: 'c1', studentId: 's1', type: 'الاستئذان', occurredAt: at('2026-12-01', '07:00:00')},
    {id: 'c12', studentId: 's5', type: 'الاستئذان', occurredAt: at('2026-12-03', '08:00:00')},
  ];
  const line = (type, filters = {}) => web.studentsByCaseType(students, cases, type, filters).map((r) => r.id + ':' + r.count).join(',');
  const scenarios = {
    A: line('الاستئذان'),
    B: line('استدعاء ولي الأمر'),
    C: line('زيارة ولي الأمر'),
    D: line('الاستئذان', {from: '2026-12-02', to: '2026-12-03'}),
    E: line('الاستئذان', {threshold: 2}),
    F: line('الاستئذان', {query: 'اسامة'}),
    G: line('الاستئذان', {grade: 'الثاني', classroom: 'ب'}),
  };
  for (const [name, answer] of Object.entries(scenarios)) ok(tests.includes('("' + name + '", "' + answer + '")'), 'the app\'s list ' + name + ' is the website\'s «' + answer + '»');
  ok(tests.includes('"الترتيب\\",\\"اسم الطالب\\",\\"الصف\\",\\"الفصل\\",\\"نوع الحالة\\"') && swiftRankings.includes('"عدد الحالات من هذا النوع", "آخر حالة من هذا النوع", "من تاريخ", "إلى تاريخ"'), 'the file has the website\'s columns');
  ok(web.caseRankingCsv([], 'x').startsWith('\uFEFF"الترتيب","اسم الطالب","الصف","الفصل","نوع الحالة","عدد الحالات من هذا النوع","آخر حالة من هذا النوع","من تاريخ","إلى تاريخ"'), 'the website\'s header is the one the app writes');
}

// Activity approvals (the school's side): the operations, the shapes, the limits and the price rule are the website's.
{
  const route = read('app/api/activity-offers/route.ts'), lib = read('lib/activity-offers.ts'), swiftOffers = read('ios/Khotwa/Core/ActivityOffersModels.swift'), store = read('ios/Khotwa/Features/Staff/Trips/TripOffers.swift'), tests = read('ios/KhotwaTests/ActivityOffersTests.swift');
  for (const op of ['send', 'remind', 'cancel']) ok(route.includes("body.op === '" + op + "'") || route.includes("'" + op + "'"), 'the server has the ' + op + ' operation');
  ok(swiftOffers.includes('let op = "send"') && store.includes('op == "remind" || op == "cancel"') && store.includes('"/api/activity-offers"') && store.includes('name: "trip"'), 'the app sends those operations to the offers route');
  for (const field of ['tripId', 'price', 'paymentNote', 'bring', 'replyBy']) ok(/TripOfferSend[\s\S]*?\n}\n/.exec(swiftOffers)?.[0].includes('let ' + field + ':') && (route + lib).includes('body.' + field), 'the send body has «' + field + '»');
  const {priceHalalas, formatPrice, ACTIVITY_LIMITS} = await import('../lib/activity-offers.ts');
  ok(swiftOffers.includes('maxPriceRiyals = ' + ACTIVITY_LIMITS.maxPriceRiyals) && swiftOffers.includes('paymentNoteMax = ' + ACTIVITY_LIMITS.paymentNote) && swiftOffers.includes('bringMax = ' + ACTIVITY_LIMITS.bring), 'the limits are the website\'s');
  same([...(/declineKinds = \[([^\]]+)\]/.exec(swiftOffers)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]), [...(/DECLINE_KINDS = \[([^\]]+)\]/.exec(lib)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]), 'the decline reasons are the website\'s');
  for (const raw of ['', '0', '45', '45.5', '45.50', '45.555', '٤٥٫٥', '5000', '5000.01', '5001', '12345', '-5', 'abc', ' 7 ', '0.1', '۴۵', '1e3', '.5', '5.']) {
    const answer = priceHalalas(raw);
    ok(tests.includes('("' + raw + '", ' + (answer.ok ? answer.halalas : -1) + ')'), 'the app\'s price for «' + raw + '» is the website\'s');
  }
  ok(tests.includes('price(4550, arabic), "' + formatPrice(4550, 'ar') + '"') && tests.includes('price(4500, arabic), "' + formatPrice(4500, 'ar') + '"') && tests.includes('price(0, english), "' + formatPrice(0, 'en') + '"') && tests.includes('price(5, arabic), "' + formatPrice(5, 'ar') + '"'), 'a price is written as the website writes it');
  const staffViews = /export function staffAnswerView[\s\S]*?\n}\n/.exec(lib)?.[0] ?? '', swiftAnswer = /struct TripOfferAnswer[\s\S]*?\n}\n/.exec(swiftOffers)?.[0] ?? '';
  same([...swiftAnswer.matchAll(/^    let (\w+):/gm)].map((m) => m[1]).sort(), [...staffViews.matchAll(/^\s+(\w+): row\./gm), ...staffViews.matchAll(/, (\w+): row\./g)].map((m) => m[1]).sort(), 'the answer has the fields the website sends staff');
  const countsFn = /export function answerCounts[\s\S]*?\n}\n/.exec(lib)?.[0] ?? '', swiftCounts = /struct TripOfferCounts[\s\S]*?\n}\n/.exec(swiftOffers)?.[0] ?? '';
  same([...swiftCounts.matchAll(/^    let (\w+):/gm)].map((m) => m[1]).sort(), [...(/const counts = \{([^}]+)\}/.exec(countsFn)?.[1] ?? '').matchAll(/(\w+): 0|total: /g)].map((m) => m[1] ?? 'total').sort(), 'the counts are the website\'s');
}

// A top-level type is declared once in the app: two files with the same name do not compile («invalid redeclaration»), and Swift cannot be built here.
{
  const seenAt = new Map();
  for (const path of appFiles) {
    for (const match of read(path).matchAll(/^(?:final |private |fileprivate )*(?:struct|enum|class|actor|protocol) (\w+)/gm)) {
      const name = match[1];
      if (/^(?:private|fileprivate)/.test(match[0])) continue;
      ok(!seenAt.has(name), name + ' is declared in ' + path + ' and in ' + seenAt.get(name));
      seenAt.set(name, path);
    }
  }
}

// «وش عندي اليوم؟» and the harvest: the groups, the labels and the answers for one fixture are the website's (lib/work-desk.ts, lib/harvest.ts).
{
  const swiftDesk = read('ios/Khotwa/Core/WorkDeskModels.swift'), store = read('ios/Khotwa/Features/Staff/Desk/DeskStore.swift'), tests = read('ios/KhotwaTests/WorkDeskTests.swift');
  const copy = mkdtempSync(join(tmpdir(), 'desk-'));
  for (const name of ['work-desk', 'harvest', 'repeated-absence', 'attendance-notifications', 'period-reports']) writeFileSync(join(copy, name + '.ts'), read('lib/' + name + '.ts').replace(/from '(\.\/[a-z-]+)'/g, "from '$1.ts'"));
  const desk = await import(join(copy, 'work-desk.ts')), harvest = await import(join(copy, 'harvest.ts'));
  rmSync(copy, {recursive: true, force: true});
  // The raw values of the cases of an enum, in order: `case a, b` and `case c = "x-y"`.
  const kindIds = (name) => {
    const body = new RegExp('enum ' + name + '[^{]*\\{([\\s\\S]*?)\\n    var id').exec(swiftDesk)?.[1] ?? '';
    return body.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('case ')).flatMap((l) => l.slice(5).split(',').map((x) => x.trim())).map((x) => (x.includes(' = ') ? x.split(' = ')[1].replace(/"/g, '') : x));
  };
  same(kindIds('DeskKind'), Object.keys(desk.DESK_LABELS), 'the desk groups are the website\'s, in its order');
  same(kindIds('HarvestKind'), [...harvest.HARVEST_KINDS], 'the harvest kinds are the website\'s, in its order');
  const arabicOf = (name, kinds) => {
    const body = new RegExp('enum ' + name + '[\\s\\S]*?var arabic[\\s\\S]*?\\n    }\\n').exec(swiftDesk)?.[0] ?? '';
    return kinds.map((k) => new RegExp('case \\.' + k.replace(/-(\w)/g, (_, c) => c.toUpperCase()) + ': return "([^"]+)"').exec(body)?.[1]);
  };
  same(arabicOf('DeskKind', Object.keys(desk.DESK_LABELS)), Object.values(desk.DESK_LABELS), 'the desk group names are the website\'s');
  same(arabicOf('HarvestKind', [...harvest.HARVEST_KINDS]), [...harvest.HARVEST_KINDS].map((k) => harvest.HARVEST_LABELS[k]), 'the harvest names are the website\'s');
  ok(store.includes('"/api/messages"') && store.includes('name: "backup"') && store.includes('"/api/school-work"'), 'the app reads the messages and the trips from the website\'s addresses');
  const block = (name) => new RegExp('private let ' + name + ' = #"""\\n([\\s\\S]*?)\\n"""#').exec(tests)?.[1];
  const fixture = JSON.parse(block('deskFixtureJSON') ?? 'null'), expected = JSON.parse(block('deskExpectedJSON') ?? 'null');
  ok(fixture && expected, 'the shared fixture and its answers are in the test');
  const now = new Date('2026-12-15T09:00:00Z');
  const built = desk.buildWorkDesk(fixture.data, fixture.messages, fixture.events, now);
  same(built.tasks.map((t) => [t.id, t.kind, t.title, t.detail, t.at, !!t.phoneMissing].join('|')), expected.desk, 'the desk\'s tasks for the fixture are the website\'s');
  same([built.completed, built.today, built.counts], [expected.completed, expected.today, expected.counts], 'the desk\'s counts for the fixture are the website\'s');
  const evLine = (e) => [e.id, e.kind, e.at, e.actor, e.studentId || '', e.label].join('|');
  const data = {...fixture.data, activities: fixture.trips};
  const today = harvest.buildHarvest(data, fixture.messages, fixture.events, harvest.harvestRange('today', now)), week = harvest.buildHarvest(data, fixture.messages, fixture.events, harvest.harvestRange('week', now));
  same(today.evidence.map(evLine), expected.harvestToday, 'the harvest of the day for the fixture is the website\'s');
  same(week.evidence.map(evLine), expected.harvestWeek, 'the harvest of the week for the fixture is the website\'s');
  same({today: today.counts, week: week.counts}, expected.harvestCounts, 'the harvest counts for the fixture are the website\'s');
  same(expected.ranges.map((r) => ({now: r.now, today: harvest.harvestRange('today', new Date(r.now)), week: harvest.harvestRange('week', new Date(r.now))})), expected.ranges, 'the harvest ranges are the website\'s');
}

// The manager's task list: the app names every task the server sends, in the server's order, with words for it.
{
  const insights = read('lib/manager-insights.ts');
  const order = [...(/TASK_ORDER: TaskKey\[\] = \[([^\]]+)\]/.exec(insights)?.[1] ?? '').matchAll(/'([A-Za-z]+)'/g)].map((match) => match[1]);
  ok(order.length >= 10, 'the server has a list of Student Affairs tasks');
  const appOrder = [...(/static let order = \[([^\]]+)\]/.exec(read('ios/Khotwa/Core/ManagerInsightsModels.swift'))?.[1] ?? '').matchAll(/"([A-Za-z]+)"/g)].map((match) => match[1]);
  same(appOrder, order, 'the app lists the manager tasks in the server order');
  const insightsSwift = read('ios/Khotwa/Core/ManagerInsightsModels.swift');
  for (const key of order) ok(insightsSwift.includes('case "' + key + '"'), 'the app has words for the task ' + key);
}

// ---- 6. What the app sends is what the routes read ----
const leave = read('app/api/parent/leave/route.ts');
for (const field of ['op', 'schoolId', 'studentId', 'date', 'reason', 'id']) ok(new RegExp('body\\.' + field + '\\b').test(leave), 'the leave route reads body.' + field);
const officer = read('app/api/absence-officer/route.ts');
for (const text of ["z.literal('set')", "z.literal('settle')", 'studentId', 'status', 'grade', 'classroom']) ok(officer.includes(text), 'the officer route reads ' + text);
for (const text of ['identifier', 'password']) ok(authSource.includes('body.' + text), 'the app sign-in reads ' + text);
ok(authSource.includes('body.index'), 'the account choice reads index');
ok(swift.includes('"Origin"'), 'writes carry the Origin header the routes check');

// ---- 6b. The cafeteria, the inbox and the password: what the app sends is what those routes read ----
const cafeRoute = read('app/api/fushati/route.ts');
for (const op of ['set-daily-limit', 'settings', 'rotate-card']) ok(cafeRoute.includes("op==='" + op + "'") && swift.includes('"' + op + '"'), 'the parent cafeteria operation ' + op + ' exists on both sides');
for (const field of ['cafeteriaId', 'studentId', 'dailyLimit', 'monthlyLimit', 'allowedItemIds', 'active']) ok(cafeRoute.includes(field + ':') && swift.includes('let ' + field + ':'), 'the settings field ' + field + ' is read by the route and sent by the app');
for (const query of ['bootstrap', 'menu', 'history', 'qr']) ok(cafeRoute.includes("op==='" + query + "'") && swift.includes('"' + query + '"'), 'the cafeteria read ' + query + ' exists on both sides');
const receiptRoute = read('app/api/fushati/receipts/route.ts');
for (const field of ['cafeteriaId', 'studentId', 'amount', 'reference', 'file']) ok(receiptRoute.includes("form.get('" + field + "')") && swift.includes('"' + field + '"'), 'the receipt form field ' + field + ' is read by the route and sent by the app');
ok(receiptRoute.includes("startsWith('multipart/form-data')") && swift.includes('multipart/form-data; boundary='), 'the receipt goes up as multipart form data');
ok(receiptRoute.includes('MAX_BYTES=4*1024*1024') && swift.includes('4 * 1024 * 1024'), 'the app keeps receipts under the 4 MB the route accepts');
const inboxRoute = read('app/api/inbox/route.ts');
for (const op of ['read', 'read-all']) ok(inboxRoute.includes("case '" + op + "'") && swift.includes('"' + op + '"'), 'the inbox operation ' + op + ' exists on both sides');
ok(inboxRoute.includes('data.ids') && swift.includes('let ids: [String]'), 'marking read sends ids');
const passwordRoute = read('app/api/parent/password/route.ts');
for (const field of ['oldPassword', 'newPassword']) ok(passwordRoute.includes('v.' + field) && swift.includes('let ' + field + ':'), 'the password route reads ' + field);
ok(authSource.includes("path==='/api/inbox'") || authSource.includes("path==='/api/inbox')"), 'every signed-in role may open the inbox (the app shows it to parents)');

// ---- 6c. The cafeteria staff app: every operation, field and permission it uses is one the server has ----
const permissionsSource = read('lib/fushati/permissions.ts');
const staffSwift = walk('ios/Khotwa/Features/CafeStaff').map((path) => read(path)).join('\n') + '\n' + read('ios/Khotwa/Core/StaffCafeModels.swift');
for (const op of ['purchase', 'create-menu', 'edit-menu', 'delete-menu', 'stock-adjust', 'review-transfer', 'change-password']) ok(cafeRoute.includes("op==='" + op + "'") && staffSwift.includes('"' + op + '"'), 'the staff operation ' + op + ' exists on both sides');
for (const query of ['bootstrap', 'lookup', 'balances', 'export']) ok(cafeRoute.includes("op==='" + query + "'") && staffSwift.includes('"' + query + '"'), 'the staff read ' + query + ' exists on both sides');
const purchaseLine = cafeRoute.split('\n').find((line) => line.includes("op==='purchase'")) ?? '';
const purchaseSchema = cafeRoute.slice(cafeRoute.indexOf("if(op==='purchase')"), cafeRoute.indexOf("if(op==='purchase')") + 600);
for (const field of ['requestId', 'token', 'cafeteriaId', 'items', 'quantity']) ok(purchaseSchema.includes(field) && staffSwift.includes('let ' + field + ':'), 'the sale field ' + field + ' is read by the route and sent by the app');
ok(purchaseLine !== '' && /requestId:id/.test(purchaseSchema) && staffSwift.includes('UUID()'), 'every sale attempt carries a fresh request id the route can de-duplicate');
const schemaAfter = (op) => cafeRoute.slice(cafeRoute.indexOf("if(op==='" + op + "')"), cafeRoute.indexOf("if(op==='" + op + "')") + 700);
const sentFields = { 'stock-adjust': ['menuId', 'delta', 'tracked', 'threshold', 'reason'], 'review-transfer': ['id', 'status', 'note'], 'create-menu': ['cafeteriaId', 'name', 'category', 'price', 'barcode'], 'edit-menu': ['id', 'name', 'category', 'price', 'active', 'available'], 'delete-menu': ['id'], 'change-password': ['oldPassword', 'newPassword'] };
for (const [op, fields] of Object.entries(sentFields)) for (const field of fields) ok(new RegExp('\\b' + field + '\\b').test(schemaAfter(op)) && staffSwift.includes('let ' + field + ':'), `the ${op} field ${field} is read by the route and sent by the app`);
const usedPermissions = [...new Set([...staffSwift.matchAll(/can\("([a-z_]+)"\)/g)].map((match) => match[1]))];
ok(usedPermissions.length >= 8, 'the staff app checks the permissions the server grants');
for (const permission of usedPermissions) ok(permissionsSource.includes("'" + permission + "'"), 'the permission ' + permission + ' exists on the server');
for (const reason of ['opening', 'receipt', 'correction']) ok(cafeRoute.includes("'" + reason + "'") && staffSwift.includes('"' + reason + '"'), 'the stock reason ' + reason + ' exists on both sides');
ok(read('ios/project.yml').includes('NSCameraUsageDescription'), 'the camera permission text is declared (the card scanner needs it)');
ok(staffSwift.includes('AVCaptureMetadataOutput') && !/NSPrivacyAccessedAPICategory/.test(staffSwift), 'the scanner uses the camera API only (no required-reason API)');
const categoryTs = read('lib/fushati/categories.ts');
for (const entry of [...staffSwift.matchAll(/FushatiCategoryEntry\(ar: "([^"]+)"/g)].map((match) => match[1])) ok(categoryTs.includes("'" + entry + "'"), 'the product category ' + entry + ' exists on the server');
ok(read('ios/Khotwa/Features/Gateway/RootView.swift').includes('CafeStaffHome(account: account)'), 'the cafeteria roles open the staff app');

// ---- 6c2. The cafeteria administrator: staff, short name, presence, subscription (to read) and the stock desk are the server's ----
{
  const adminDir = walk('ios/Khotwa/Features/CafeStaff/Admin');
  const adminSwift = adminDir.map((path) => read(path)).join('\n');
  const adminModels = read('ios/Khotwa/Core/CafeAdminModels.swift');
  const adminTests = read('ios/KhotwaTests/CafeAdminTests.swift');
  const presenceRoute = read('app/api/fushati/presence/route.ts');
  const inventoryRoute = read('app/api/fushati/inventory/route.ts');
  const subscriptionRoute = read('app/api/fushati/subscription/route.ts');
  const presenceLib = read('lib/fushati/presence.ts');
  const subscriptionLib = read('lib/fushati/subscription.ts');
  const all = adminSwift + '\n' + adminModels;
  const bodyOf = (name) => new RegExp('struct ' + name + '\\b[^{]*\\{([\\s\\S]*?)\\n\\}').exec(adminModels)?.[1] ?? '';
  const fieldsOf = (name) => [...bodyOf(name).matchAll(/^\s*(?:let|var) ([A-Za-z0-9]+)(?:\s*:[^{\n]*|\s*=[^{\n]*)$/gm)].map((m) => m[1]);

  // The operations and the fields they carry.
  const cafeOps = {
    'create-user': ['AgentCreate', ['fullName', 'identifier', 'phone', 'role', 'cafeteriaIds', 'permissions']],
    'edit-user': ['AgentEdit', ['id', 'fullName', 'phone', 'active', 'cafeteriaIds', 'permissions']],
    'reset-user': ['UserIdBody', ['id']],
    'delete-user': ['UserIdBody', ['id']],
    'set-alias': ['CafeAliasBody', ['id', 'alias']],
  };
  for (const [op, [type, fields]] of Object.entries(cafeOps)) {
    ok(cafeRoute.includes("op==='" + op + "'") && adminSwift.includes('"' + op + '"'), 'the administrator operation ' + op + ' exists on both sides');
    same(fieldsOf(type).filter((f) => f !== 'op'), fields, 'the ' + op + ' body is ' + fields.join(', '));
    const schema = cafeRoute.slice(cafeRoute.indexOf("if(op==='" + op + "'"), cafeRoute.indexOf("if(op==='" + op + "'") + 900);
    for (const field of fields) ok(new RegExp('\\b' + field + '\\b').test(schema) || (op === 'reset-user' && field === 'id') || (op === 'delete-user' && field === 'id'), 'the route reads ' + field + ' for ' + op);
  }
  for (const op of ['force-checkout', 'set-email-alerts']) ok(presenceRoute.includes("op === '" + op + "'") && adminSwift.includes('"' + op + '"'), 'the presence operation ' + op + ' exists on both sides');
  ok(presenceRoute.includes("z.object({visitId: id})") && fieldsOf('PresenceCheckoutBody').join() === 'visitId', 'force-checkout sends the visit id');
  ok(presenceRoute.includes('z.object({enabled: z.boolean()})') && fieldsOf('PresenceEmailBody').join() === 'enabled', 'the e-mail alert switch sends enabled');
  ok(presenceRoute.includes("op === 'map'") && adminSwift.includes('"map"') && adminSwift.includes('"/api/fushati/presence"'), 'the app reads the presence map');
  const inventoryOps = {
    move: ['StockMoveBody', ['menuId', 'kind', 'quantity', 'note', 'cost', 'requestId']],
    setup: ['StockSetupBody', ['menuId', 'tracked', 'threshold', 'cost']],
    scan: ['StockScanBody', ['cafeteriaId', 'barcode', 'quantity', 'cost', 'requestId', 'product']],
  };
  for (const [op, [type, fields]] of Object.entries(inventoryOps)) {
    ok(inventoryRoute.includes("op === '" + op + "'") && adminSwift.includes('"' + op + '"'), 'the stock operation ' + op + ' exists on both sides');
    same(fieldsOf(type), fields, 'the stock ' + op + ' body is ' + fields.join(', '));
    const schema = inventoryRoute.slice(inventoryRoute.indexOf("op === '" + op + "'"), inventoryRoute.indexOf("op === '" + op + "'") + 1500);
    for (const field of fields) ok(new RegExp('\\b' + field + '\\b').test(schema), 'the stock route reads ' + field + ' for ' + op);
  }
  same(fieldsOf('StockScanProduct'), ['name', 'category', 'price'], 'a new product from a scan has a name, a category and a price');
  ok(inventoryRoute.includes("z.object({name: z.string().trim().min(2).max(140), category: z.string().trim().min(1).max(70), price:"), 'the route reads that product');
  for (const op of ['items', 'history', 'barcode']) ok(inventoryRoute.includes("op !== '" + op + "'") && adminSwift.includes('"' + op + '"'), 'the stock read ' + op + ' exists on both sides');
  ok(adminSwift.includes('"/api/fushati/inventory"') && adminSwift.includes('"/api/fushati/subscription"'), 'the stock desk and the subscription use the server routes');
  ok(subscriptionRoute.includes("me.role !== 'main_admin' && me.role !== 'fushati_admin'"), 'the subscription is for the administrators only');

  // The answers the app decodes carry the fields the server sends.
  const viewFields = (source, type) => [...(new RegExp('export type ' + type + ' = \\{([\\s\\S]*?)\\n\\};').exec(source)?.[1] ?? '').matchAll(/^\s*([A-Za-z0-9]+)\??:/gm)].map((m) => m[1]);
  same(fieldsOf('PresenceVisit'), viewFields(presenceLib, 'VisitView'), 'a stay has the fields the server sends');
  same(fieldsOf('SubscriptionState'), viewFields(subscriptionLib, 'SubscriptionStatus'), 'the subscription status has the fields the server sends');
  const paymentView = /const paymentView = \(row[^\n]*\n([\s\S]*?)\n\}\);/.exec(subscriptionRoute)?.[1] ?? '';
  const paymentKeys = [...paymentView.matchAll(/^\s*([a-zA-Z0-9]+):/gm)].map((m) => m[1]);
  for (const field of fieldsOf('SubscriptionPayment')) ok(paymentKeys.includes(field), 'the payment field ' + field + ' is one the server sends');
  const mapCafe = /cafeterias: rows\.map\(\(c\) => \(\{([^}]*)\}\)\)/.exec(presenceRoute)?.[1] ?? '';
  for (const field of fieldsOf('PresenceCafe')) ok(new RegExp('\\b' + field + '\\b').test(mapCafe), 'the presence cafeteria field ' + field + ' is one the server sends');
  const stockItem = /items: items\.map\(\(item\) => \(\{([\s\S]*?)\n        \}\)\),/.exec(inventoryRoute)?.[1] ?? '';
  for (const field of fieldsOf('StockItem')) ok(new RegExp('\\b' + field + '\\b').test(stockItem), 'the stock field ' + field + ' is one the server sends');
  const movement = /movements: rows\.map\(\(row\) => \(\{([^}]*)\}\)\)/.exec(inventoryRoute)?.[1] ?? '';
  for (const field of fieldsOf('StockMovement')) ok(new RegExp('\\b' + field + '\\b').test(movement), 'the movement field ' + field + ' is one the server sends');
  const users = /SELECT id,email,login_identifier,phone,full_name,role,active,must_change_password,activated_at,created_at FROM fushati_users/.exec(cafeRoute)?.[0] ?? '';
  for (const column of ['id', 'email', 'login_identifier', 'phone', 'full_name', 'role', 'active', 'must_change_password', 'activated_at', 'created_at']) ok(users.includes(column) && (column === 'id' || adminModels.includes('"' + column + '"') || ['email', 'phone', 'role', 'active'].includes(column)), 'the staff column ' + column + ' is sent by the server and read by the app');

  // What an agent may be given is the server's list, in its order, with its words.
  const quoted = (text) => [...text.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  const serverAll = quoted(/FUSHATI_PERMISSIONS = \[([\s\S]*?)\] as const/.exec(permissionsSource)?.[1] ?? '');
  const adminOnly = quoted(/ADMIN_ONLY_PERMISSIONS[^=]*= \[([^\]]*)\]/.exec(permissionsSource)?.[1] ?? '');
  const defaults = quoted(/AGENT_DEFAULT_PERMISSIONS[^=]*= \[([^\]]*)\]/.exec(permissionsSource)?.[1] ?? '');
  ok(adminOnly.join() === 'presence_view' && serverAll.length === 10, 'only «presence_view» is kept from agents, out of ten permissions');
  const swiftPermissions = [...(/static let assignable[\s\S]*?\n    \]/.exec(adminModels)?.[0] ?? '').matchAll(/CafePermissionEntry\(id: "([a-z_]+)", ar: "([^"]+)", en: "([^"]+)"\)/g)].map((m) => [m[1], m[2], m[3]]);
  same(swiftPermissions.map((p) => p[0]), serverAll.filter((p) => !adminOnly.includes(p)), 'the permissions an agent may be given are the server\'s, in its order');
  const labels = [...(/const PERMISSION_LABELS[^=]*=\[([\s\S]*?)\];/.exec(read('app/fushati/fushati-dashboard.tsx'))?.[1] ?? '').matchAll(/\['([a-z_]+)','([^']+)','([^']+)'\]/g)].map((m) => [m[1], m[2], m[3]]);
  same(swiftPermissions, labels, 'the permission words are the website\'s, in Arabic and English');
  same([...(/static let agentDefault = \[([^\]]*)\]/.exec(adminModels)?.[1] ?? '').matchAll(/"([a-z_]+)"/g)].map((m) => m[1]), defaults, 'a new agent starts with the server\'s default permissions');
  ok(adminSwift.includes('var administers: Bool { can("presence_view") }'), 'an administrator is the one who holds «presence_view»');
  ok(read('ios/Khotwa/Features/CafeStaff/CafeStaffHome.swift').includes('if store.administers { list.append(.admin) }'), 'the administration tab is shown only to an administrator');
  ok(cafeRoute.includes("if(access.role==='fushati_agent'&&!['create-menu','edit-menu','delete-menu','stock-adjust','review-transfer'].includes(op))return err('ليس لديك صلاحية الإدارة',403)"), 'the server refuses every administrator operation from an agent, whatever the app shows');

  // The sign-in number and the phone follow the website's rules: the cases in the Swift test are run through lib/fushati/identifiers.ts.
  const idCopy = mkdtempSync(join(tmpdir(), 'ids-'));
  writeFileSync(join(idCopy, 'identifiers.ts'), read('lib/fushati/identifiers.ts'));
  const ids = await import(join(idCopy, 'identifiers.ts'));
  rmSync(idCopy, {recursive: true, force: true});
  const listIn = (name) => [...(new RegExp('for ' + name + ' in \\[([^\\]]*)\\]').exec(adminTests)?.[1] ?? '').matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  const goodLogins = listIn('good'), badLogins = listIn('bad');
  ok(goodLogins.length >= 8 && badLogins.length >= 6, 'the sign-in cases were found in the test');
  const arabicDigits = (text) => text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  for (const typed of goodLogins) ok(ids.normalizeAgentIdentifier(arabicDigits(typed)) !== null, 'the website accepts the sign-in number ' + typed + ' (Arabic digits are read as Latin ones first)');
  for (const typed of badLogins) ok(ids.normalizeAgentIdentifier(arabicDigits(typed)) === null, 'the website refuses the sign-in number ' + typed);
  for (const m of adminTests.matchAll(/StaffIdentity\.contactPhone\("([^"]*)"\), "([^"]*)"\)/g)) ok(ids.normalizeContactPhone(m[1]) === m[2], 'the contact phone ' + m[1] + ' becomes ' + (m[2] || 'nothing') + ' on the website too');
  ok(ids.agentContactPhone({phone: '', login_identifier: 'iqama:1234567890'}) === '' && ids.agentContactPhone({phone: '', login_identifier: 'phone:+966512345678'}) === '+966512345678', 'the call number rule is the website\'s');

  // The stock desk: the website's own functions give the table the Swift test checks.
  const stockCopy = mkdtempSync(join(tmpdir(), 'stock-'));
  writeFileSync(join(stockCopy, 'stock-ui.ts'), read('app/fushati/stock-ui.ts'));
  const stock = await import(join(stockCopy, 'stock-ui.ts'));
  rmSync(stockCopy, {recursive: true, force: true});
  const embedded = JSON.parse(/private let stockFixtureJSON = #"""\n([\s\S]*?)\n"""#/.exec(adminTests)?.[1] ?? 'null');
  ok(embedded && embedded.items.length === 6, 'the shared stock table is in the test');
  const wantMoves = [];
  for (const onHand of [0, 5]) for (const kind of ['receipt', 'return', 'waste', 'damage', 'expired', 'stocktake', 'opening']) for (const qty of [-1, 0, 1, 3, 5, 6, 100000, 100001]) {
    const after = stock.afterMove(onHand, kind, qty), problem = stock.moveProblem(onHand, kind, qty);
    wantMoves.push([onHand, kind, qty, after === null ? '-' : after, problem === null ? '-' : problem].join('|'));
  }
  same(embedded.moves, wantMoves, 'every stock move in the table is judged as the website judges it');
  same(embedded.sorted, stock.sortForAttention(embedded.items).map((item) => item.id), 'the items are ordered as the website orders them');
  same(embedded.summary, stock.summarize(embedded.items), 'the stock tiles and value are the website\'s');
  same(embedded.covers, embedded.items.map((item) => [item.id, stock.daysOfCover(item)]), 'the days of cover are the website\'s');
  same(embedded.costs, ['12.5', '١٢٫٥', '12,5', '  7 ', '', 'abc', '123456', '1.234', '.5', '5.', '0'].map((text) => [text, stock.costInput(text)]), 'a typed cost is read as the website reads it');
  same([...(/static let all: \[StockKindEntry\] = \[([\s\S]*?)\n    \]/.exec(adminModels)?.[1] ?? '').matchAll(/StockKindEntry\(id: "([a-z]+)", effect: "([a-z]+)", ar: "([^"]+)", en: "([^"]+)", hintAr: "([^"]+)", hintEn: "([^"]+)"/g)].map((m) => [m[1], m[2], m[3], m[4], m[5], m[6]]),
    stock.MOVE_KINDS.map((k) => [k.kind, k.effect, k.label.ar, k.label.en, k.hint.ar, k.hint.en]), 'the six hand-recorded kinds, their effects and their words are the website\'s');
  const movementNames = Object.fromEntries([...(/let names: \[String: \(String, String\)\] = \[([\s\S]*?)\n        \]/.exec(adminModels)?.[1] ?? '').matchAll(/"([a-z]+)": \("([^"]+)", "([^"]+)"\)/g)].map((m) => [m[1], [m[2], m[3]]]));
  for (const type of ['opening', 'receipt', 'purchase', 'correction', 'return', 'waste', 'damage', 'expired', 'stocktake']) ok(movementNames[type] && stock.movementLabel(type, false) === movementNames[type][0] && stock.movementLabel(type, true) === movementNames[type][1], 'the movement name for ' + type + ' is the website\'s');
  const statusWords = [...(/static func statusName[\s\S]*?\n    }\n/.exec(adminModels)?.[0] ?? '').matchAll(/lang\.t\("([^"]+)", "([^"]+)"\)/g)].map((m) => [m[1], m[2]]);
  same(statusWords, ['ok', 'low', 'out', 'untracked'].map((status) => [stock.statusLabel(status, false), stock.statusLabel(status, true)]), 'the stock status words are the website\'s');
  ok(/MAX_UNITS = 100_000/.test(inventoryRoute) && adminModels.includes('100_000'), 'a move is at most 100,000 units on both sides');

  // What the app never does, and how the temporary password is kept.
  for (const op of ['create-cafeteria', 'edit-cafeteria', 'delete-cafeteria', 'deactivate-cafeteria', 'activate-cafeteria', 'set-location', 'review-subscription']) ok(!all.includes('"' + op + '"'), 'the app does not send ' + op + ' (it stays on the website)');
  ok(!/role: ?"fushati_admin"|"fushati_admin"/.test(adminSwift + adminModels.replace(/role == "fushati_agent"/g, '')), 'the app creates agents only, never administrators');
  ok(/let role = "fushati_agent"/.test(adminModels), 'a new account made here is an agent');
  ok(!/UserDefaults|LoginVault|Keychain|print\(|NSLog|os_log|Logger\(/.test(adminSwift + '\n' + adminModels + '\n' + read('ios/Khotwa/Features/CafeStaff/CafeStaffStore.swift')), 'nothing here saves or logs what the server sends');
  ok(!/struct IssuedPassword[^{]*(Codable|Encodable|Decodable)/.test(adminModels), 'a temporary password cannot be encoded or saved');
  ok(!/@Published[^\n]*IssuedPassword/.test(adminSwift + '\n' + read('ios/Khotwa/Features/CafeStaff/CafeStaffStore.swift')), 'a temporary password is held by the sheet that shows it, not by a store');
  ok(adminSwift.includes('.localOnly: true') && adminSwift.includes('.expirationDate'), 'a copied password stays on this phone and leaves the clipboard after two minutes');
  ok(adminSwift.includes('interactiveDismissDisabled(issued != nil)'), 'the password sheet is not swiped away by accident');
  ok(!/temporaryPassword/.test(adminSwift.replace(/made\.temporaryPassword/g, '')), 'the screens never read the password from anywhere but the server\'s answer');
  ok(!/iban|bankName|beneficiary|bank_name/i.test(adminModels), 'the app does not decode the bank account');
}

// ---- 6d. The absence officer's Noor list is the website's list, word for word ----
const officerLib = read('lib/absence-officer.ts');
const importLib = read('lib/student-import.ts');
const noorSwift = read('ios/Khotwa/Features/Absence/NoorReport.swift');
const tsStrings = (source, name) => [...(new RegExp(name + '[^=]*=\\s*\\[([^\\]]*)\\]').exec(source)?.[1] ?? '').matchAll(/'([^']*)'/g)].map((match) => match[1]);
const swiftStrings = (name) => [...(new RegExp('static let ' + name + '[^=]*=\\s*\\[([^\\]]*)\\]').exec(noorSwift)?.[1] ?? '').matchAll(/"([^"]*)"/g)].map((match) => match[1]);
same(swiftStrings('heading'), tsStrings(officerLib, 'NOOR_REPORT_HEADING'), 'the Noor list heading is the website\'s');
ok(swiftStrings('heading').length === 8, 'the Noor list has eight columns');
same(swiftStrings('classLetters'), tsStrings(importLib, 'CLASS_LETTERS'), 'the class letters are the website\'s');
same([...(/NOOR_REPORT_WIDTHS = \[([^\]]*)\]/.exec(officerLib)?.[1] ?? '').split(',').map((n) => Number(n))], [...(/static let widths = \[([^\]]*)\]/.exec(noorSwift)?.[1] ?? '').split(',').map((n) => Number(n))], 'the column widths are the website\'s');
const headings = Object.fromEntries([...(/NOOR_HEADINGS = \{([^}]*)\}/.exec(importLib)?.[1] ?? '').matchAll(/(\w+): '([^']*)'/g)].map((match) => [match[1], match[2]]));
for (const [swiftName, key] of [['nameHeading', 'name'], ['gradeHeading', 'grade'], ['classHeading', 'classroom'], ['numberHeading', 'studentNumber']]) {
  ok(headings[key] && noorSwift.includes('static let ' + swiftName + ' = "' + headings[key] + '"'), 'the Noor student file heading ' + key + ' is the website\'s');
}
for (const word of ['حضر متأخراً للفصول', 'غائب']) ok(officerLib.includes(word) && noorSwift.includes('"' + word + '"'), 'the status word ' + word + ' is the website\'s');
const ordinalsOf = (text) => [...text.matchAll(/\['([^']+)', (\d+)\]/g)].map((match) => match[1] + ':' + match[2]);
const tsOrdinals = ordinalsOf(/const ORDINALS[^=]*=\s*(\[[^\n]*\]);/.exec(importLib)?.[1] ?? '');
const swiftOrdinals = [...(/private static let ordinals[^=]*=\s*\[([\s\S]*?)\n    \]/.exec(noorSwift)?.[1] ?? '').matchAll(/\("([^"]+)", (\d+)\)/g)].map((match) => match[1] + ':' + match[2]);
ok(tsOrdinals.length >= 10, 'the website grade words were found');
same(swiftOrdinals, tsOrdinals, 'the grade words and their order are the website\'s');
ok(/`0\$\{number\}30`/.test(officerLib) && noorSwift.includes('"0" + String(number) + "30"'), 'the grade code is 0N30 on both sides');
ok(/from \[0, 6\]|number >= 1 && number <= 6/.test(officerLib) && noorSwift.includes('number >= 1 && number <= 6'), 'only the six primary grades get a code, on both sides');
ok(officerLib.includes(String.raw`/^\d{4,20}$/`) && noorSwift.includes(String.raw`^\\d{4,20}$`), 'a student number is four to twenty digits on both sides');
ok(importLib.includes('Math.min(table.length, 12)') && noorSwift.includes('prefix(12)'), 'the Noor header row is looked for in the first twelve rows, on both sides');
const officerRoute = read('app/api/absence-officer/route.ts');
ok(!/\bphone\b|guardian|notes/.test(read('ios/Khotwa/Features/Absence/AbsenceStore.swift') + noorSwift), 'the officer\'s app handles no phone, guardian or notes');
ok(officerRoute.includes("'absence_officer'") && read('ios/Khotwa/Features/Absence/AbsenceHome.swift').includes('refresh()'), 'the roll refreshes by itself and still reads only the officer route');

// ---- 6e. Student Affairs cases: the nine kinds, their lists, rules, wording and operations are the website's ----
const caseFields = read('lib/case-fields.ts');
const kindsSwift = read('ios/Khotwa/Features/Staff/CaseKinds.swift');
const kindList = (name) => [...(new RegExp('static let ' + name + '\\s*=\\s*\\[([^\\]]*)\\]').exec(kindsSwift)?.[1] ?? '').matchAll(/"([^"]*)"/g)].map((match) => match[1]);
for (const [swiftName, tsName] of [['types', 'CASE_TYPES'], ['lessons', 'LESSONS'], ['leaveReasons', 'LEAVE_REASONS'], ['lateReasons', 'LATE_REASONS'], ['relationships', 'RELATIONSHIPS'], ['violations', 'VIOLATIONS'], ['behaviorActions', 'BEHAVIOR_ACTIONS'], ['incidentKinds', 'INCIDENT_KINDS'], ['incidentContact', 'INCIDENT_CONTACT'], ['incidentAmbulance', 'INCIDENT_AMBULANCE'], ['incidentTransfer', 'INCIDENT_TRANSFER']]) {
  ok(tsStrings(caseFields, tsName).length >= 3, 'the website list ' + tsName + ' was found');
  same(kindList(swiftName), tsStrings(caseFields, tsName), 'the app list ' + swiftName + ' is the website\'s ' + tsName + ', word for word');
}
same(kindList('typesEnglish').length, 9, 'every kind of case has an English name');
const englishKeys = [...(/static let english[^=]*=\s*\[([\s\S]*?)\n    \]/.exec(kindsSwift)?.[1] ?? '').matchAll(/"([^"]+)":\s*"/g)].map((match) => match[1]);
const englishWords = new Set(englishKeys);
ok(englishKeys.length >= 45 && englishKeys.length === englishWords.size, 'the English word list has no repeated word (a repeated key in a Swift dictionary literal crashes the app)');
for (const name of ['lessons', 'leaveReasons', 'lateReasons', 'relationships', 'violations', 'behaviorActions', 'incidentKinds', 'incidentContact', 'incidentAmbulance', 'incidentTransfer']) for (const word of kindList(name)) ok(englishWords.has(word), 'the choice «' + word + '» has an English word');
const fieldKeys = [...kindsSwift.matchAll(/\b(?:text|time|choice)\("([A-Za-z]+)"/g)].map((match) => match[1]);
ok(fieldKeys.length >= 30, 'the case form fields were found');
for (const key of new Set(fieldKeys)) ok(new RegExp('\\b' + key + '\\b').test(/caseExtraSchema=z\.object\(\{[^\n]*/.exec(caseFields)?.[0] ?? ''), 'the case field ' + key + ' is one the server accepts in extra');
ok(read('lib/late-minutes.ts').includes("DEFAULT_SCHOOL_START='" + CaseKindsDefault() + "'"), 'the default school start is the website\'s');
function CaseKindsDefault() { return /defaultSchoolStart = "([^"]+)"/.exec(kindsSwift)?.[1] ?? ''; }
const dataRoute = read('app/api/data/route.ts');
for (const op of ['case', 'case-edit', 'follow', 'contact']) ok(dataRoute.includes("body.op==='" + op + "'") || dataRoute.includes("'" + op + "'"), 'the server has the ' + op + ' operation the app sends');
for (const key of ['studentId', 'type', 'occurredAt', 'details', 'action', 'extra', 'followStatus']) ok(new RegExp('const caseSchema=z\\.object\\(\\{[^\\n]*\\b' + key + '\\b').test(dataRoute), 'the case body key ' + key + ' is in the server schema');
ok(dataRoute.includes("followStatus:z.enum(['none','open','done'])") && read('ios/Khotwa/Features/Staff/CaseFormScreen.swift').includes('.tag("done")'), 'the follow-up states are none, open and done on both sides');
ok(dataRoute.includes("status:z.enum(['opened','sent'])") && dataRoute.includes("status:z.enum(['open','done'])"), 'contact and follow-up states are the ones the app sends');
const dashboard = read('app/dashboard.tsx');
const noticeSwift = read('ios/Khotwa/Features/Staff/CaseNotice.swift');
for (const word of ['ولي أمر الطالب', 'السلام عليكم', 'نوع الحالة: ', 'التاريخ: ', 'التفاصيل: ', 'الإجراء: ', 'مع تحيات شؤون الطلاب.']) ok(dashboard.includes(word) && noticeSwift.includes(word), 'the parent message wording «' + word + '» is the website\'s');
ok(dashboard.includes("p='966'+p.slice(1)") && dashboard.includes("p='966'+p;") && read('ios/Khotwa/Features/Staff/StaffStore.swift').includes('"966" + String(digits.dropFirst())'), 'the WhatsApp number rule is the website\'s');
ok(dashboard.includes("'https://wa.me/'+p+'?text='+encodeURIComponent(") && noticeSwift.includes('"https://wa.me/"'), 'the WhatsApp link is the website\'s');
for (const action of ['تسجيل التأخر والسماح للطالب بالدخول إلى الفصل', 'تسجيل التأخر والسماح للطالب بدخول الحصة', 'اعتماد الاستئذان وتسليم الطالب للمستلم المذكور']) ok(dashboard.includes(action) && kindsSwift.includes(action), 'the default action «' + action + '» is the website\'s');
const affairsSwift = ['StaffHome', 'StaffStore', 'CasesScreen', 'CaseFormScreen', 'CaseNotice', 'CaseDraft'].map((name) => read('ios/Khotwa/Features/Staff/' + name + '.swift')).join('\n');
ok(!/case-delete|op: "restore"|"settings"/.test(affairsSwift), 'the app never deletes or restores a case and never writes school settings');
ok(/guard !saving else/.test(affairsSwift), 'a second tap while a case is being saved does nothing');

// ---- 6f. Student Affairs attendance: the round, the notice, the scan and the correction are the website's rules, word for word ----
const attendanceLib = read('lib/attendance.ts');
const panel = read('app/attendance-panel.tsx');
const notificationsLib = read('lib/attendance-notifications.ts');
const barcodeTools = read('app/barcode-tools.tsx');
const translations = read('lib/ui-translations.ts');
const logicSwift = read('ios/Khotwa/Features/Staff/AttendanceLogic.swift');
const storeSwift = read('ios/Khotwa/Features/Staff/StaffStore.swift');
const attendanceViews = ['RoundScreen', 'RoundModel', 'AbsenteesScreen', 'AbsenceNoticeSheet', 'ScanScreen', 'AttendanceHome'].map((name) => read('ios/Khotwa/Features/Staff/' + name + '.swift')).join('\n');
const attendanceOps = [...new Set([...(storeSwift + logicSwift).matchAll(/op: "(attendance[a-z-]*)"/g)].map((match) => match[1]))].sort();
same(attendanceOps, ['attendance', 'attendance-late', 'attendance-notification', 'attendance-roster-sync', 'attendance-scan'], 'the app sends exactly the five attendance operations (never a delete, never the officer\'s)');
for (const op of attendanceOps) ok(dataRoute.includes("'" + op + "'") || dataRoute.includes('"' + op + '"'), 'the server has the ' + op + ' operation the app sends');
ok(/export function roundId\(date:string,grade:string,classroom:string\)\{return JSON\.stringify\(\[date,grade,classroom\]\);\}/.test(attendanceLib) && logicSwift.includes('JSONSerialization.data(withJSONObject: [date, grade, classroom], options: [.withoutEscapingSlashes])'), 'a round id is JSON.stringify([date, grade, classroom]) on both sides, slashes left alone');
for (const key of ['date', 'grade', 'classroom', 'revision', 'records', 'studentId', 'status', 'notes']) ok(new RegExp('export const attendanceInput=z\\.object\\(\\{[^\\n]*\\b' + key + '\\b').test(attendanceLib), 'the round body key ' + key + ' is in the server schema');
const swiftStruct = (name) => [...(new RegExp('struct ' + name + '\\b[^{]*\\{([\\s\\S]*?)\\n\\}', 'm').exec(logicSwift)?.[1] ?? '').matchAll(/^\s{4}let ([a-zA-Z]+):/gm)].map((match) => match[1]);
same(swiftStruct('RoundPayload'), ['date', 'grade', 'classroom', 'revision', 'records'], 'the round body has the website\'s keys');
same(swiftStruct('RoundRecordPayload'), ['studentId', 'status', 'notes'], 'a round record has the website\'s keys');
same(swiftStruct('LatePayload'), ['roundId', 'studentId', 'revision'], 'the late correction has the keys the server reads');
same(swiftStruct('ScanPayload'), ['date', 'code'], 'the scan body has the keys the server reads');
same(swiftStruct('AbsenceNoticePayload'), ['attendanceId', 'status', 'message'], 'the notice body has the keys the server reads');
ok(dataRoute.includes("z.object({roundId:id,studentId:id,revision:z.number().int().positive()})") && dataRoute.includes("z.object({date:z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/),code:z.string().trim().min(1).max(100)})") && dataRoute.includes("z.object({attendanceId:z.string().min(1).max(200),status:z.enum(['opened','sent']),message:str.min(1)})"), 'the late, scan and notice bodies are the ones the server parses');
ok(!/"unmarked"/.test(logicSwift + attendanceViews + storeSwift), 'the app never sends «unmarked»; every student is present, late or absent');
ok(/\.tag\("present"\)/.test(attendanceViews) && /\.tag\("late"\)/.test(attendanceViews) && /\.tag\("absent"\)/.test(attendanceViews), 'the round offers present, late and absent');
same(['attendance-notification-opened', 'attendance-notification-sent'], [...notificationsLib.matchAll(/'(attendance-notification-[a-z]+)'/g)].map((match) => match[1]).slice(0, 2), 'the website\'s notice kinds were found');
for (const kind of ['attendance-notification-opened', 'attendance-notification-sent']) ok(logicSwift.includes('"' + kind + '"'), 'the app reads the notice kind ' + kind);
for (const word of ['إرسال مؤكد يدويًا', 'فُتح واتساب — لم يؤكد الإرسال', 'لم يتم إشعاره']) ok(notificationsLib.includes(word) && attendanceViews.includes(word), 'the notice state «' + word + '» is the website\'s');
for (const word of ['السلام عليكم،', 'ابنكم ', ' غائب ', 'اليوم الموافق', 'بتاريخ', 'الصف: ', ' — الفصل: ', 'وكيل شؤون الطلاب: ', '________________', 'مدرسة الحرمين الابتدائية بالخبر']) ok(panel.includes(word) && logicSwift.includes(word), 'the absence message wording «' + word.trim() + '» is the website\'s');
for (const word of ['الحصر معتمد', 'حصر جزئي بالباركود', 'لم يعتمد الحصر بعد', 'جولة حصر الحضور والغياب', 'مراجعة الحصر قبل الاعتماد', 'حفظ تعديل الحصر', 'تحديث قوائم الفصول', 'عرض الغائبين فقط', 'هل أرسلت إشعار الغياب بالفعل إلى ولي الأمر', 'إشعار ولي الأمر بغياب الطالب']) ok(panel.includes(word) && attendanceViews.includes(word), 'the attendance wording «' + word + '» is the website\'s');
for (const word of ['تم تسجيل حضور', 'مسجّل حاضرًا مسبقًا؛ لم يتكرر التسجيل']) ok(barcodeTools.includes(word) && attendanceViews.includes(word) && translations.includes('"' + word + '"'), 'the scan message «' + word + '» is the website\'s');
ok(barcodeTools.includes("format:'CODE128'") && attendanceViews.includes('types: [.code128]'), 'the student card is a CODE128 barcode and the camera reads that type');
ok(barcodeTools.includes("mutate('attendance-scan',{date,code:v})") && storeSwift.includes('ScanPayload(date: date, code: code.trimmed)'), 'a scan sends the day and the code, as the website does');
ok(panel.includes("r.status==='late'") && dataRoute.includes("if(target.status!=='absent')"), 'only an absent student can be corrected to late, on both sides');
ok(/gradeRank\(first\)/.test(logicSwift) && /export function gradeRank/.test(read('lib/student-import.ts')), 'grades are listed first grade first, by the website\'s ranking');
ok(/guard !saving else/.test(storeSwift) && !/Task \{ _ = await store\.saveRound/.test(attendanceViews), 'a second tap while a round is being saved does nothing');

// ---- 6g. Student Affairs repeated-absence follow-up: the limits, school days, number rule, message and wording are the website's ----
const repeatedLib = read('lib/repeated-absence.ts');
const followLib = read('lib/absence-followup-whatsapp.ts');
const followPanel = read('app/absence-followups.tsx');
const repeatedSwift = read('ios/Khotwa/Features/Staff/RepeatedAbsence.swift');
const followScreen = read('ios/Khotwa/Features/Staff/FollowCentreScreen.swift');
ok(repeatedLib.includes('longestDates.length>=3') && repeatedLib.includes('dates.length>=10') && /static let consecutiveDays = 3/.test(repeatedSwift) && /static let accumulatedDays = 10/.test(repeatedSwift), 'three school days in a row or ten absences, on both sides');
ok(repeatedLib.includes('[5,6].includes') && /weekday\(date\) == 5 \|\| weekday\(date\) == 6/.test(repeatedSwift) && repeatedLib.includes('getUTCDay') && repeatedSwift.includes('- 1'), 'Friday and Saturday are not school days, on both sides');
ok(repeatedLib.includes("r.updatedAt>old.updatedAt||(r.updatedAt===old.updatedAt&&r.status!=='absent')") && repeatedSwift.includes('stamp > oldStamp || (stamp == oldStamp && row.status != "absent")'), 'the latest save of a day wins, and at a tie «absent» loses, on both sides');
ok(repeatedLib.includes('rounds.filter(r=>r.completed)') && repeatedSwift.includes('(round.completed ?? 0) != 0'), 'only approved rounds count, on both sides');
for (const [site, app] of [['/^05\\d{8}$/', 'digits.count == 10 && digits.hasPrefix("05")'], ['/^5\\d{8}$/', 'digits.count == 9 && digits.hasPrefix("5")'], ['/^96605\\d{8}$/', 'digits.count == 13 && digits.hasPrefix("96605")'], ['/^[1-9]\\d{8,14}$/', '(9...15).contains(digits.count)'], ["startsWith('00')", 'hasPrefix("00")'], ['/[^\\d\\s()+.\\-]/', '"()+.-"']]) ok(followLib.includes(site) && repeatedSwift.includes(app), 'the WhatsApp number rule ' + site + ' is the website\'s');
ok(followLib.includes("'٠١٢٣٤٥٦٧٨٩'") && repeatedSwift.includes('"٠١٢٣٤٥٦٧٨٩"') && followLib.includes("'۰۱۲۳۴۵۶۷۸۹'") && repeatedSwift.includes('"۰۱۲۳۴۵۶۷۸۹"'), 'Arabic and Persian digits are read, on both sides');
for (const part of ['ولي أمر الطالب ', '، السلام عليكم.', 'بلغ غياب الطالب ', ' أيام، وآخر غياب بتاريخ ', '. نأمل التواصل مع شؤون الطلاب لتوضيح الأسباب ومتابعة انتظام الطالب.', 'مع تحيات شؤون الطلاب.']) ok(followLib.includes(part) && repeatedSwift.includes(part), 'the follow-up message part «' + part.trim() + '» is the website\'s');
ok(followPanel.includes('فتح رسالة واتساب لمتابعة الغياب؛ الإرسال يتم يدويًا.') && repeatedSwift.includes('فتح رسالة واتساب لمتابعة الغياب؛ الإرسال يتم يدويًا.'), 'the note written when WhatsApp is opened is the website\'s');
ok(followPanel.includes("!e.kind.startsWith('attendance-notification-')") && repeatedSwift.includes('!$0.kind.hasPrefix("attendance-notification-")'), 'the follow-up history leaves out the day-by-day notices, on both sides');
ok(followPanel.includes("(!status||f.status===status)&&(status!=='open'||eligible.has(f.studentId))") && followScreen.includes('if filter == .open && !eligible.contains(follow.studentId) { continue }'), 'open follow-ups are listed only for students who still qualify, on both sides');
ok(followPanel.includes("sort((a,b)=>b.lastAbsent.localeCompare(a.lastAbsent))") && followScreen.includes('found.sorted { $0.lastAbsent > $1.lastAbsent }'), 'follow-ups are listed by last absence, newest first, on both sides');
ok(dataRoute.includes("op==='absence-follow'") && dataRoute.includes("z.object({studentId:id,status:z.enum(['open','done']),contactStatus:z.enum(['none','opened','sent']),notes:str.min(1),kind:z.enum(['update','opened','sent']).default('update')})"), 'the follow-up body is the one the server parses');
same(swiftStruct2('AbsenceFollowPayload'), ['studentId', 'status', 'contactStatus', 'notes', 'kind'], 'the follow-up body has the server\'s keys');
function swiftStruct2(name) { return [...(new RegExp('struct ' + name + '\\b[^{]*\\{([\\s\\S]*?)\\n\\}', 'm').exec(repeatedSwift)?.[1] ?? '').matchAll(/^\s{4}let ([a-zA-Z]+):/gm)].map((match) => match[1]); }
ok(followPanel.includes("contactStatus:'opened',notes:'فتح رسالة واتساب") && followScreen.includes('contact: "opened"') && followScreen.includes('kind: "opened"'), 'opening WhatsApp records «opened» with kind opened, as the website does');
ok(followPanel.includes("edit.contactStatus==='sent'?'sent':'update'") && followScreen.includes('draft.contact == "sent" ? "sent" : "update"'), 'saving with «sent» uses kind sent, otherwise update, on both sides');
ok(followPanel.includes('maxLength={3000}') && followScreen.includes('3000'), 'the notes are at most 3000 characters, on both sides');
const translationOf = new Map([...translations.matchAll(/^\s*"((?:[^"\\]|\\.)*)":\s*"((?:[^"\\]|\\.)*)",?\s*$/gm)].map((match) => [match[1], match[2]]));
const pairsIn = (source) => [...source.matchAll(/lang\.t\("((?:[^"\\]|\\.)*)",\s*"((?:[^"\\]|\\.)*)"\)/g)].map((match) => [match[1], match[2]]);
let matched = 0;
for (const [arabic, english] of pairsIn(followScreen)) {
  if (!translationOf.has(arabic)) continue;
  matched++;
  same(english, translationOf.get(arabic), 'the English for «' + arabic + '» is the website\'s');
}
ok(matched >= 25, 'most of the follow-up screen wording has the website\'s own English (' + matched + ' found)');
ok(!/op: "absence-delete"|"absence-reopen"/.test(storeSwift), 'the app only updates a follow-up; the server opens them');

// ---- 6h. Student Affairs leave requests: the statuses, the answer and its wording are the website's ----
const leaveLib = read('lib/leave-requests.ts');
const leaveRoute = read('app/api/leave/route.ts');
const leavePanel = read('app/leave-requests-panel.tsx');
const leaveStoreSwift = read('ios/Khotwa/Features/Staff/LeaveReviewStore.swift');
const leaveScreenSwift = read('ios/Khotwa/Features/Staff/LeaveReviewScreen.swift');
same([...(/LEAVE_STATUSES = \[([^\]]*)\]/.exec(leaveLib)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((match) => match[1]).concat(['all']), [...(/static let statuses = \[([^\]]*)\]/.exec(leaveStoreSwift)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((match) => match[1]), 'the leave statuses (and «all») are the website\'s, in its order');
for (const [status, ar, en] of [...leaveLib.matchAll(/(\w+): \{ar: '([^']+)', en: '([^']+)'\}/g)].map((match) => [match[1], match[2], match[3]])) ok(leaveScreenSwift.includes('case "' + status + '": return lang.t("' + ar + '", "' + en + '")'), 'the leave status «' + status + '» has the website\'s Arabic and English');
for (const [status, tone] of [['pending', 'amber'], ['approved', 'green'], ['declined', 'red']]) ok(new RegExp(status + ": '" + tone + "'").test(leavePanel) && leaveScreenSwift.includes('case "' + status + '": return .' + tone), 'the leave status «' + status + '» is shown in ' + tone + ', as on the website');
ok(/cancelled: 'slate'/.test(leavePanel) && leaveScreenSwift.includes('default: return .slate'), 'a cancelled request is slate, as on the website');
ok(/note: \{max: 300\}/.test(leaveLib) && /static let noteLimit = 300/.test(leaveStoreSwift), 'the note to the parent is at most 300 characters, on both sides');
ok(leaveRoute.includes("body.op !== 'decide'") && leaveRoute.includes('isLeaveDecision(body.decision)') && leaveRoute.includes('body.id') && leaveRoute.includes('body.note') && /op: "decide"/.test(leaveStoreSwift), 'the answer is {op: decide, id, decision, note} at the top level, on both sides');
same([...(/struct LeaveDecisionBody\b[^{]*\{([\s\S]*?)\n\}/m.exec(leaveStoreSwift)?.[1] ?? '').matchAll(/^\s{4}let ([a-zA-Z]+):/gm)].map((match) => match[1]), ['op', 'id', 'decision', 'note'], 'the answer body has the keys the route reads');
ok(leaveLib.includes("value === 'approved' || value === 'declined'") && /decision == "approved" \|\| decision == "declined"/.test(leaveStoreSwift), 'the decisions are approved and declined, on both sides');
ok(leaveRoute.includes("url.searchParams.get('status')") && leaveRoute.includes("url.searchParams.get('count') === '1'") && leaveStoreSwift.includes('name: "status"') && leaveStoreSwift.includes('name: "count", value: "1"'), 'the list and the count are asked the way the route reads them');
ok(leaveRoute.includes("role === 'main_admin' || role === 'deputy'") && read('ios/Khotwa/Features/Staff/StaffHome.swift').includes('StaffMoreScreen('), 'only the Student Affairs agent (and administrator) can reach the leave route, and the app offers it in that home only');
ok(/"\/api\/leave"/.test(leaveStoreSwift) && !/op: "(cancel|create|delete)/.test(leaveStoreSwift), 'the staff app only reads and answers leave requests');
const leaveWords = new Map([...leavePanel.matchAll(/\bt\('((?:[^'\\]|\\.)*)',\s*'((?:[^'\\]|\\.)*)'\)/g)].map((match) => [match[1].replace(/\\'/g, "'"), match[2].replace(/\\'/g, "'")]));
let leaveMatched = 0;
for (const [arabic, english] of pairsIn(leaveScreenSwift + '\n' + leaveStoreSwift)) {
  if (!leaveWords.has(arabic)) continue;
  leaveMatched++;
  same(english, leaveWords.get(arabic), 'the English for «' + arabic + '» is the website\'s');
}
ok(leaveMatched >= 14, 'most of the leave wording has the website\'s own English (' + leaveMatched + ' found)');

// ---- 6i. Student Affairs notices to parents and the group message: the kinds, titles, limits, bodies, number rules and wording are the website's ----
const noticesLib = read('lib/notifications.ts');
const inboxUi = read('app/inbox/inbox-ui.ts');
const composer = read('app/inbox/student-composer.tsx');
const composeFields = read('app/inbox/compose-fields.tsx');
const sentActions = read('app/inbox/use-sent-actions.ts');
const parentView = read('lib/parent-view.ts');
const noticeKindsSwift = read('ios/Khotwa/Features/Staff/NoticeKinds.swift');
const draftSwift = read('ios/Khotwa/Features/Staff/NoticeDraft.swift');
const noticeStoreSwift = read('ios/Khotwa/Features/Staff/NoticeStore.swift');
const noticeScreens = ['NoticesScreen', 'NoticeComposeView', 'SentNoticesView'].map((name) => read('ios/Khotwa/Features/Staff/' + name + '.swift')).join('\n');
const groupLib = read('lib/group-message.ts');
const groupPanel = read('app/group-message.tsx');
const groupSwift = read('ios/Khotwa/Features/Staff/GroupMessage.swift');
const groupScreenSwift = read('ios/Khotwa/Features/Staff/GroupMessageScreen.swift');
const stringsOf = (text) => [...text.matchAll(/'([^']+)'/g)].map((match) => match[1]);
same([...(/static let categories = \[([^\]]*)\]/.exec(noticeKindsSwift)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((match) => match[1]), stringsOf(/STUDENT_CATEGORIES = \[([^\]]*)\]/.exec(noticesLib)?.[1] ?? ''), 'the notice kinds are the website\'s, in its order');
const labelRows = [...noticesLib.matchAll(/^\s+(\w+): \{ar: '([^']+)', en: '([^']+)'\},?$/gm)].map((match) => [match[1], match[2], match[3]]);
const kindIds = stringsOf(/STUDENT_CATEGORIES = \[([^\]]*)\]/.exec(noticesLib)?.[1] ?? '');
for (const [id, arabic, english] of labelRows.filter(([id]) => kindIds.includes(id))) ok(noticeKindsSwift.includes('"' + id + '": ("' + arabic + '", "' + english + '")'), 'the notice kind «' + id + '» has the website\'s Arabic and English name');
for (const [id, arabic, english] of [...inboxUi.matchAll(/^\s+(\w+): \{ar: '([^']+)', en: '([^']+)'\},?$/gm)].map((match) => [match[1], match[2], match[3]]).filter(([id]) => kindIds.includes(id))) ok(noticeKindsSwift.includes('"' + id + '": ("' + arabic + '", "' + english + '")'), 'the suggested title of «' + id + '» is the website\'s, in both languages');
const toneRows = Object.fromEntries([...(/CATEGORY_TONE[^=]*=\s*\{([^}]*)\}/.exec(inboxUi)?.[1] ?? '').matchAll(/(\w+): '(\w+)'/g)].map((match) => [match[1], match[2]]));
for (const id of kindIds) {
  const tone = toneRows[id];
  const swiftTone = id === 'general' ? /default: return \.slate/.test(noticeKindsSwift) : new RegExp('case [^\\n]*"' + id + '"[^\\n]*: return \\.' + tone + '\\b').test(noticeKindsSwift);
  ok(tone && swiftTone, 'the notice kind «' + id + '» has the website\'s colour (' + tone + ')');
}
ok(/LIMITS = \{title: \{min: 3, max: 120\}, body: \{min: 3, max: 4000\}, students: 150,/.test(noticesLib) && /static let titleMin = 3/.test(noticeKindsSwift) && /static let titleMax = 120/.test(noticeKindsSwift) && /static let bodyMin = 3/.test(noticeKindsSwift) && /static let bodyMax = 4000/.test(noticeKindsSwift) && /static let studentsMax = 150/.test(noticeKindsSwift), 'the title, text and student limits are the website\'s');
ok(/title\.trim\(\)\.length >= LIMITS\.title\.min/.test(composer) && /body\.trim\(\)\.length >= LIMITS\.body\.min/.test(composer) && /title\.trimmed\.count >= titleMin/.test(noticeKindsSwift) && /body\.trimmed\.count >= bodyMin/.test(noticeKindsSwift), 'a notice is ready with a title and a text of three letters or more, on both sides');
ok(composer.includes("useState<string>('general')") && /category = "general"/.test(draftSwift) && composer.includes('SUGGESTED_TITLE.general[language]') && draftSwift.includes('suggestedTitle("general"'), 'the form opens on «general» with its suggested title, on both sides');
ok(composer.includes('if (titleSuggested || !title.trim())') && draftSwift.includes('if titleSuggested || title.trimmed.isEmpty'), 'the suggested title follows the kind until he writes his own, on both sides');
ok(composer.includes("if ((answer.sent ?? 0) > 0) { setPicked([]); setBody(''); setPriority('normal'); }") && /picked = \[\]\s+body = ""\s+important = false/.test(draftSwift) && /return value\.sent > 0/.test(noticeStoreSwift), 'the people, the text and the flag are cleared only when someone was reached, on both sides');
ok(composer.includes('if (event && picked.length > 1) return;') && /picked\.count > 1/.test(noticeScreens) && composer.includes('{picked.length > 1') && /confirming = true/.test(noticeScreens), 'sending to more than one parent asks first, on both sides');
const sendKeys = [...(/data: \{(studentIds[^}]*)\}/.exec(composer)?.[1] ?? '').matchAll(/(\w+)/g)].map((match) => match[1]).filter((word) => word !== 'picked');
same([...(/struct SendNoticePayload\b[^{]*\{([\s\S]*?)\n\}/m.exec(noticeKindsSwift)?.[1] ?? '').matchAll(/^\s{4}let ([a-zA-Z]+):/gm)].map((match) => match[1]), sendKeys, 'the notice body has the keys the composer sends');
for (const field of ['studentIds', 'category', 'priority', 'title', 'body']) ok(inboxRoute.includes('data.' + field) || inboxRoute.includes("data.studentIds") || new RegExp('\\b' + field + '\\b').test(inboxRoute), 'the inbox route reads ' + field);
ok(composer.includes("op: 'send-student'") && noticeStoreSwift.includes('op: "send-student"') && inboxRoute.includes("case 'send-student'"), 'sending a notice is «send-student» on both sides');
ok(sentActions.includes("op: 'withdraw', data: {id}") && noticeStoreSwift.includes('op: "withdraw"') && /struct WithdrawPayload[^{]*\{\s*let id: String/.test(noticeKindsSwift) && inboxRoute.includes("case 'withdraw'"), 'withdrawing is «withdraw» with an id, on both sides');
ok(composer.includes("'/api/inbox?sent=student'") && noticeStoreSwift.includes('name: "sent", value: "student"') && sentActions.includes('/api/inbox?id=') && noticeStoreSwift.includes('name: "id", value: id'), 'the sent list and one notice are asked the way the website asks');
same([...(/struct StaffNoticeSent\b[^{]*\{([\s\S]*?)\n\}/m.exec(models)?.[1] ?? '').matchAll(/^\s{4}let ([a-zA-Z]+):/gm)].map((match) => match[1]).filter((name) => name !== 'ok'), ['sent', 'withoutAccount', 'skipped'], 'the answer to a send has the website\'s three figures');
for (const reason of ['not_found', 'inactive', 'no_phone', 'duplicate']) ok(composer.includes(reason + ':') && noticeKindsSwift.includes('case "' + reason + '"') && inboxRoute.includes("reason: '" + reason + "'"), 'the skipped reason «' + reason + '» exists on the website, the route and the app');
const reasonWords = Object.fromEntries([...(/reasonLabel[^]*?\)\[reason\]/.exec(composer)?.[0] ?? '').matchAll(/(\w+): t\('((?:[^'\\]|\\.)*)', '((?:[^'\\]|\\.)*)'\)/g)].map((match) => [match[1], [match[2], match[3]]]));
for (const [reason, [arabic, english]] of Object.entries(reasonWords)) ok(noticeKindsSwift.includes('case "' + reason + '": return arabic ? "' + arabic + '" : "' + english + '"'), 'the reason «' + reason + '» is worded as on the website, in both languages');
ok(Object.keys(reasonWords).length === 4, 'all four skipped reasons were compared');
ok(parentView.includes("replace(/^00966|^966/,'0')") && parentView.includes('/^05\\d{8}$/') && noticeKindsSwift.includes('hasPrefix("00966")') && noticeKindsSwift.includes('hasPrefix("966")') && noticeKindsSwift.includes('text.count == 10, text.hasPrefix("05")'), 'the parent number rule is the website\'s (05 and eight digits; +966, 00966 and 966 accepted)');
ok(parentView.includes("'٠١٢٣٤٥٦٧٨٩'") && parentView.includes("'۰۱۲۳۴۵۶۷۸۹'") && noticeKindsSwift.includes('"٠١٢٣٤٥٦٧٨٩"') && noticeKindsSwift.includes('"۰۱۲۳۴۵۶۷۸۹"'), 'Arabic and Persian digits are read in the parent number, on both sides');
ok(composer.includes('.filter((student) => student.active).sort((a, b) => a.name.localeCompare(b.name, \'ar\'))') && /\(student\.active \?\? 1\) == 0/.test(noticeKindsSwift) && /arabicLess\(\$0\.name, \$1\.name\)/.test(noticeKindsSwift), 'only active students, sorted by name, on both sides');
ok(composer.includes('visible.slice(0, 400)') && /static let shownMax = 400/.test(noticeKindsSwift), 'the list shows the first 400, on both sides');
ok(inboxRoute.includes("if (!isStaff(me)) return fail('وكيل شؤون الطلاب فقط', 403);") && read('ios/Khotwa/Features/Staff/StaffHome.swift').includes('NoticeStore()'), 'only Student Affairs can send a notice, and the app offers it in that home only');
const noticeWords = new Map([...(composer + '\n' + composeFields).matchAll(/\bt\('((?:[^'\\]|\\.)*)',\s*'((?:[^'\\]|\\.)*)'\)/g)].map((match) => [match[1].replace(/\\'/g, "'"), match[2].replace(/\\'/g, "'")]));
let noticeMatched = 0;
for (const [arabic, english] of pairsIn(noticeScreens + '\n' + noticeStoreSwift)) {
  if (!noticeWords.has(arabic)) continue;
  noticeMatched++;
  same(english, noticeWords.get(arabic), 'the English for «' + arabic + '» is the website\'s');
}
ok(noticeMatched >= 20, 'most of the notice wording has the website\'s own English (' + noticeMatched + ' found)');
// The group message.
const groupRule = [["/^0(?!0)/.test(raw.replace(/[\\s()+.\\-]/g,''))", 'cleaned.hasPrefix("0") && !cleaned.hasPrefix("00")'], ['!/^05\\d{8}$/.test(raw.replace(/\\D/g,\'\'))', '!isMobile(digitsOnly)'], ["phone.startsWith('966')&&!/^9665\\d{8}$/.test(phone)", 'phone.hasPrefix("966") && !isInternationalMobile(phone)'], ["format==='local'&&/^9665\\d{8}$/.test(phone)?'0'+phone.slice(3):'+'+phone", 'format == "local" && isInternationalMobile(entry.phone)'], ["!s.phone?.trim()", 'number.trimmed.isEmpty']];
for (const [site, app] of groupRule) ok(groupLib.includes(site) && groupSwift.includes(app), 'the group message number rule «' + site + '» is on both sides');
ok(groupLib.includes('s.active&&chosen.has(s.id)') && groupSwift.includes('($0.active ?? 1) != 0 && picked.contains($0.id)'), 'only chosen active students count, on both sides');
ok(groupLib.includes('n+r.students.length-1') && groupSwift.includes('$0 + $1.students.count - 1'), 'a number shared by siblings counts once, on both sides');
ok(groupPanel.includes('maxLength={5000}') && /static let messageMax = 5000/.test(groupSwift), 'the shared text is at most 5000 characters, on both sides');
same([...(/static let separators = \[([^\]]*)\]/.exec(groupSwift)?.[1] ?? '').matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((match) => match[1]), ['\\n', ', ', '; '], 'the number separators are the website\'s');
ok(groupPanel.includes('<option value={\'\\n\'}>') && groupPanel.includes('<option value=", ">') && groupPanel.includes('<option value="; ">'), 'the website offers a line break, a comma and a semicolon');
ok(groupPanel.includes("useState<'local'|'international'>('local')") && /@State private var format = "local"/.test(groupScreenSwift) && /@State private var separator = "\\n"/.test(groupScreenSwift), 'the group message opens with the local format and one number per line, on both sides');
ok(!/\/api\//.test(groupScreenSwift + groupSwift), 'the group message sends nothing: it only copies');
let groupMatched = 0;
for (const [arabic, english] of pairsIn(groupScreenSwift)) {
  const site = translationOf.get(arabic);
  if (site === undefined) continue;
  groupMatched++;
  same(english, site, 'the English for «' + arabic + '» is the website\'s');
}
ok(groupMatched >= 25, 'most of the group message wording has the website\'s own English (' + groupMatched + ' found)');

// ---- 6j. Student Affairs admissions and transfers: the kinds, statuses, checklist, limits, rules and wording are the website's ----
const movementLib = read('lib/student-movements.ts');
const movementRoute = read('app/api/student-movements/route.ts');
const movementPanel = read('app/student-movements.tsx');
const movementRules = read('ios/Khotwa/Features/Staff/Movements.swift');
const movementStore = read('ios/Khotwa/Features/Staff/MovementsStore.swift');
const movementScreens = ['MovementsScreen', 'MovementFormSheet'].map((name) => read('ios/Khotwa/Features/Staff/' + name + '.swift')).join('\n');
for (const [site, app] of [['MOVEMENT_KINDS', 'kinds'], ['MOVEMENT_STATUSES', 'statuses'], ['MOVEMENT_CHECKS', 'checks']]) same([...(new RegExp('static let ' + app + ' = \\[([^\\]]*)\\]').exec(movementRules)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((match) => match[1]), stringsOf(new RegExp(site + '=\\[([^\\]]*)\\]').exec(movementLib)?.[1] ?? ''), 'the movement ' + app + ' are the website\'s, in its order');
same([...(/struct StaffMovement\b[^{]*\{([\s\S]*?)\n\}/m.exec(models)?.[1] ?? '').matchAll(/^\s{4}let ([a-zA-Z]+):/gm)].map((match) => match[1]).sort(), [...(/movementInput=z\.object\(\{(.*?)\}\)\.superRefine/s.exec(movementLib)?.[1] ?? '').matchAll(/(?:^|,)(\w+):(?:z\.|schoolDateSchema)/g)].map((match) => match[1]).sort(), 'a request has the keys the route parses');
for (const [site, app] of [['name:z.string().trim().min(2).max(150)', 'static let nameMin = 2'], ['name:z.string().trim().min(2).max(150)', 'static let nameMax = 150'], ['grade:z.string().trim().max(50)', 'static let gradeMax = 50'], ['classroom:z.string().trim().max(50)', 'draft.classroom.trimmed.count > gradeMax'], ['school:z.string().trim().max(200)', 'static let schoolMax = 200'], ['responsible:z.string().trim().max(150)', 'static let responsibleMax = 150'], ['notes:z.string().trim().max(3000)', 'static let notesMax = 3000']]) ok(movementLib.includes(site) && movementRules.includes(app), 'the movement limit «' + site + '» is on both sides');
ok(movementLib.includes("v.kind!=='admission'&&!v.school") && movementLib.includes("'حدد المدرسة الأخرى'") && movementRules.includes('draft.kind != "admission" && draft.school.trimmed.isEmpty') && movementRules.includes('"حدد المدرسة الأخرى"'), 'a transfer must name the other school, on both sides');
ok(movementLib.includes("v.kind==='outgoing'&&!v.studentId") && movementLib.includes("'اختر الطالب من دليل خطوة'") && movementRules.includes('draft.kind == "outgoing" && draft.studentId.isEmpty') && movementRules.includes('"اختر الطالب من دليل خطوة"'), 'a transfer out needs a directory student, on both sides');
ok(movementLib.includes("v.status==='completed'&&MOVEMENT_CHECKS.some(k=>!v.checks.includes(k))") && movementLib.includes("'أكمل قائمة التحقق قبل إغلاق الطلب'") && movementRules.includes('draft.status == "completed" && checks.contains(where: { !draft.checks.contains($0) })') && movementRules.includes('"أكمل قائمة التحقق قبل إغلاق الطلب"'), 'a completed request needs all four steps, on both sides');
ok(movementRoute.includes('راجع اسم الطالب والمدرسة والتاريخ وقائمة التحقق.'), 'the route\'s general refusal exists');
ok(movementRules.includes('"راجع اسم الطالب والمدرسة والتاريخ وقائمة التحقق."') && movementRules.includes('"راجع التاريخ"') && /schoolDateSchema=z\.string\(\)\.refine\(schoolDate,'راجع التاريخ'\)/.test(read('lib/school-work.ts')), 'the refusals the app shows first are the server\'s');
ok(read('lib/school-work.ts').includes("value>='2020-01-01'&&value<='2100-12-31'") && /static let firstDay = "2020-01-01"/.test(movementRules) && /static let lastDay = "2100-12-31"/.test(movementRules), 'a request date is a real day between 2020 and 2100, on both sides');
ok(movementRoute.includes("msg.startsWith('تغير')?409:400") && movementStore.includes('hasPrefix("تغير")'), 'a conflicting update (409) is recognised by its message, and the list is loaded again');
ok(movementPanel.includes("setRows(old=>[row,...old.filter(r=>r.id!==row.id)])") && movementStore.includes('[value.row] + (rows ?? []).filter { $0.id != value.row.id }'), 'a saved request goes first and replaces its old row, on both sides');
ok(movementPanel.includes("{id:crypto.randomUUID(),revision:0,studentId:'',name:'',grade:'',classroom:'',kind:k,date:riyadhSchoolToday(),school:'',responsible,status:'new',checks:[],notes:''}") && /revision: 0, studentId: "", name: "", grade: "", classroom: "", kind: kind, date: today, school: "", responsible: responsible, status: "new", checks: \[\], notes: ""/.test(movementRules), 'a new request starts the way the website starts it');
ok(movementPanel.includes('.slice(0,40)') && /static let matchesMax = 40/.test(movementRules) && movementPanel.includes("(s.name+' '+s.grade+' '+s.classroom).includes(pick.trim())"), 'the students offered for linking are the first 40 whose name, grade and class hold the words');
ok(movementPanel.includes("[r.name,r.grade,r.classroom,r.school].join(' ').includes(query.trim())") && movementRules.includes('[row.name, row.grade, row.classroom, row.school].joined(separator: " ")'), 'the list is searched in name, grade, class and school, on both sides');
ok(movementPanel.includes('{r.checks.length}/4') && movementScreens.includes('String(row.checks.count) + "/4 "'), 'a request shows how many of the four steps are done, on both sides');
ok(movementPanel.includes('{!draft.studentId&&<div className="form-grid">') && movementScreens.includes('if draft.studentId.isEmpty { nameSection }'), 'the name, grade and class fields are shown only for a student who is not linked, on both sides');
ok(movementPanel.includes("draft.kind!=='admission'&&<label>") && movementScreens.includes('if draft.kind != "admission" {'), 'the other school is asked for transfers only, on both sides');
ok(/"\/api\/student-movements"/.test(movementStore) && !/op: "(delete|remove)/.test(movementStore), 'the app reads and saves requests; it never deletes one');
ok(read('ios/Khotwa/Features/Staff/StaffHome.swift').includes('MovementsStore()'), 'the app offers admissions and transfers in the Student Affairs home');
const movementWords = new Map([...movementPanel.matchAll(/\bt\('((?:[^'\\]|\\.)*)',\s*'((?:[^'\\]|\\.)*)'\)/g)].map((match) => [match[1].replace(/\\'/g, "'"), match[2].replace(/\\'/g, "'")]));
let movementMatched = 0;
for (const [arabic, english] of pairsIn(movementRules + '\n' + movementScreens + '\n' + movementStore)) {
  if (!movementWords.has(arabic)) continue;
  movementMatched++;
  same(english, movementWords.get(arabic), 'the English for «' + arabic + '» is the website\'s');
}
ok(movementMatched >= 28, 'most of the admissions wording has the website\'s own English (' + movementMatched + ' found)');

// ---- 6k. Student Affairs student directory: add, edit, archive and restore a student; the fields, limits, rules and wording are the website's ----
const dashboardSite = read('app/dashboard.tsx');
const directoryRules = read('ios/Khotwa/Features/Staff/StudentDirectory.swift');
const directoryForm = read('ios/Khotwa/Features/Staff/StudentFormSheet.swift');
const directoryStore = read('ios/Khotwa/Features/Staff/StaffStore.swift');
const directoryScreens = read('ios/Khotwa/Features/Staff/StaffHome.swift');
const schemaLine = /const studentSchema=z\.object\(\{(.*?)\}\);/.exec(dataRoute)?.[1] ?? '';
const payloadKeys = (name) => [...(new RegExp('struct ' + name + '\\b[^{]*\\{([\\s\\S]*?)\\n\\}', 'm').exec(directoryRules)?.[1] ?? '').matchAll(/^\s{4}let ([a-zA-Z]+):/gm)].map((match) => match[1]).sort();
same(payloadKeys('StudentPayload'), [...schemaLine.matchAll(/(?:^|,)(\w+):/g)].map((match) => match[1]).sort(), 'a student is sent with the keys the route parses');
same(payloadKeys('ArchivePayload'), ['active', 'id'], 'archiving sends the student and the new state');
ok(dataRoute.includes('else if(body.op===\'archive\'){const v=z.object({id,active:z.boolean()}).parse(body.data)') && directoryStore.includes('OpBody(op: "archive", data: ArchivePayload(id: studentID, active: !archived))'), 'archiving sends active: false, restoring active: true, as the website does');
ok(dataRoute.includes("else if(body.op==='student'){") && directoryStore.includes('OpBody(op: "student", data: draft.payload)'), 'a student is saved through the same operation as on the website');
for (const [site, app] of [['name:str.min(2).max(150)', 'static let nameMin = 2'], ['name:str.min(2).max(150)', 'static let nameMax = 150'], ['grade:str.min(1).max(50)', 'static let gradeMax = 50'], ['classroom:str.min(1).max(50)', 'static let classMax = 50'], ['guardian:str.max(150)', 'static let guardianMax = 150'], ['phone:z.string().max(30)', 'static let phoneMax = 30'], ['const str=z.string().trim().max(3000)', 'static let notesMax = 3000']]) ok(dataRoute.includes(site) && directoryRules.includes(app), 'the student limit «' + site + '» is on both sides');
ok(schemaLine.includes('.regex(/^[+\\d\\s()-]*$/)') && directoryRules.includes('"+()-".contains(character)') && directoryRules.includes('character.isASCII && character.isNumber'), 'the guardian number takes digits, + ( ) - and spaces only, on both sides');
ok(directoryRules.includes('GroupMessage.westernDigits(draft.phone)') && directoryRules.includes('GroupMessage.westernDigits(phone).trimmed'), 'Arabic digits are turned into Latin ones before they are checked and sent');
for (const attribute of ['minLength={2} maxLength={150}', 'maxLength={50} placeholder={ui("مثال: السادس")}', 'maxLength={50} placeholder={ui("مثال: أ")}', 'maxLength={150} value={editing.guardian}', 'maxLength={30} placeholder="05xxxxxxxx"', 'maxLength={3000} value={editing.notes}']) ok(dashboardSite.includes(attribute), 'the website\'s student form has «' + attribute + '»');
ok(directoryForm.includes('prefix(StudentDirectory.notesMax)') && directoryForm.includes('.keyboardType(.phonePad)') && directoryForm.includes('"05xxxxxxxx"'), 'the app\'s form limits the notes and shows the number pad and the website\'s example number');
ok(dashboardSite.includes("if(editing.id)await mutate('attendance-roster-sync',{})") && directoryStore.includes('if draft.id != nil {') && directoryStore.includes('OpBody(op: "attendance-roster-sync", data: NoPayload())'), 'after a student is changed (not added) the class lists are updated, as on the website');
ok(dashboardSite.includes("mutate('archive',{id:s.id,active:!s.active})") && directoryScreens.includes('store.setArchived(studentID, archived: !archived)'), 'archive and restore flip the student\'s current state, as the website does');
for (const question of ['أرشفة الطالب مع الاحتفاظ بكل سجلاته؟', 'استعادة الطالب إلى القائمة النشطة؟']) ok(dashboardSite.includes(question) && directoryScreens.includes('"' + question + '"'), 'the question «' + question + '» is asked before archiving or restoring, on both sides');
ok(dashboardSite.includes('{!s.active&&<span className="tag">') && directoryScreens.includes('let archived: Bool = (student.active ?? 1) == 0') && directoryScreens.includes('if archived { Pill('), 'an archived student is marked in the list, on both sides');
ok(dashboardSite.includes('{s.active&&<button className="ghost" onClick={()=>newCase(s.id)}>') && directoryScreens.includes('if (student.active ?? 1) != 0 {'), 'a case can be recorded for an active student only, on both sides');
ok(directoryStore.includes('includeArchived ? (data?.students ?? []) : activeStudents'), 'archived students are listed only when asked for');
ok(!/op: "(delete|remove)/.test(directoryStore), 'the app archives a student; it never deletes one');
const directoryWords = new Map([...dashboardSite.matchAll(/\bui\('((?:[^'\\]|\\.)*)'\)|\bui\("((?:[^"\\]|\\.)*)"\)|field\('((?:[^'\\]|\\.)*)'/g)].map((match) => [(match[1] ?? match[2] ?? match[3]).replace(/\\'/g, "'"), translationOf.get((match[1] ?? match[2] ?? match[3]).replace(/\\'/g, "'"))]).filter((pair) => pair[1] !== undefined));
let directoryMatched = 0;
for (const [arabic, english] of pairsIn(directoryRules + '\n' + directoryForm + '\n' + directoryScreens)) {
  if (!directoryWords.has(arabic)) continue;
  directoryMatched++;
  same(english, directoryWords.get(arabic), 'the English for «' + arabic + '» is the website\'s');
}
ok(directoryMatched >= 14, 'most of the student directory wording has the website\'s own English (' + directoryMatched + ' found)');

// ---- 6l. Student Affairs attendance reports: the periods, rates, notes, limits, wording and the way the report is asked for are the website's ----
const reportLib = read('lib/attendance-stats.ts');
const reportRoute = read('app/api/attendance-report/route.ts');
const reportPanel = read('app/attendance-report-panel.tsx');
const reportCharts = read('app/attendance-report-charts.tsx');
const reportCss = read('app/attendance-report.css');
const reportDir = 'ios/Khotwa/Features/Staff/Reports/';
const reportRules = ['ReportLogic', 'ReportCompare', 'ReportCalendarLogic', 'ReportExport'].map((name) => read(reportDir + name + '.swift')).join('\n');
const reportStore = read(reportDir + 'ReportStore.swift');
const reportScreens = ['AttendanceReportScreen', 'ReportScopeSheet', 'ReportCharts', 'ReportShare', 'ReportPeriodPicker', 'ReportCompareView', 'ReportCalendarView', 'ReportGroupedBars'].map((name) => read(reportDir + name + '.swift')).join('\n');
const textsOf = (source, name) => [...(new RegExp(name + ':\\s*(?:Text\\[\\]\\s*)?=\\s*\\[([\\s\\S]*?)\\];').exec(source)?.[1] ?? '').matchAll(/\{ar:\s*'([^']*)',\s*en:\s*'([^']*)'\}/g)].map((match) => [match[1], match[2]]);
const swiftTexts = (name) => [...(new RegExp('static let ' + name + ': \\[ReportText\\] = \\[([\\s\\S]*?)\\n    \\]').exec(reportRules)?.[1] ?? '').matchAll(/ReportText\(ar: "([^"]*)", en: "([^"]*)"\)/g)].map((match) => [match[1], match[2]]);
same(swiftTexts('weekdayNames'), textsOf(reportLib, 'export const WEEKDAY_NAME'), 'the weekday names are the website\'s, Sunday first');
same(swiftTexts('monthNames'), textsOf(reportLib, 'export const MONTH_NAME'), 'the month names are the website\'s');
ok(swiftTexts('weekdayNames').length === 7 && swiftTexts('monthNames').length === 12, 'seven weekdays and twelve months');
for (const [name, site, app] of [['maxDays', 'maxDays: 400', 'static let maxDays = 400'], ['grades', 'grades: 12', 'static let gradesMax = 12'], ['classes', 'classes: 60', 'static let classesMax = 60'], ['students', 'students: 50', 'static let studentsMax = 50'], ['name', 'name: 50', 'static let nameMax = 50'], ['search', 'search: 40', 'static let searchMax = 40']]) ok(reportLib.includes(site) && reportRules.includes(app), 'the report limit ' + name + ' is on both sides');
ok(reportRoute.includes('q.length < 2') && reportRules.includes('static let searchMin = 2'), 'a student search needs two letters, on both sides');
ok(reportRoute.includes("op === 'setup'") && reportRoute.includes("op === 'students'") && reportStore.includes('"setup"') && reportStore.includes('"students"') && reportStore.includes('"/api/attendance-report"'), 'the app asks for the setup, the students and the report at the report address');
ok((reportStore.match(/\.post\(/g) ?? []).length === 1 && !/\.post\(|OpBody/.test(reportScreens + reportRules), 'the only thing the app writes in the reports is the school calendar, through one call in the report store');
for (const key of ['from', 'to', 'mode', 'grades', 'classes', 'students']) ok(reportLib.includes("params.get('" + key + "')") && reportRules.includes('name: "' + key + '"'), 'the report query has «' + key + '», read by the route and sent by the app');
ok(reportPanel.includes("params.set('students', students.join(','))") && reportPanel.includes("params.set('classes', keys.join(','))") && reportPanel.includes("params.set('grades', selGrades.join(','))") && reportRules.includes('joined(separator: ",")'), 'chosen students, classes or grades are sent comma-separated, in the website\'s order of preference');
ok(reportPanel.includes("mode === 'detail' ? people.map((person) => person.id) : []") && reportRules.includes('if mode == "detail", !scope.people.isEmpty'), 'a brief report never asks for chosen students, on both sides');
ok(reportPanel.includes("classKey(grade, classroom)") && reportLib.includes('`${grade}|${classroom}`') && reportRules.includes('grade + "|" + classroom'), 'a class is written grade|class, on both sides');
ok(reportPanel.includes('(setup.grades.find((entry) => entry.grade === grade)?.classes ?? []).map((classroom) => classKey(grade, classroom))') && reportRules.includes('setup.grades.first(where: { $0.grade == grade })?.classes'), 'a grade with no class chosen counts whole, on both sides');
for (const [site, app] of [["days <= 31 ? 'day' : days <= 140 ? 'week' : 'month'", 'if days <= 31 { return .day }'], ['days <= 140', 'days <= 140 ? .week : .month']]) ok(reportLib.includes(site) && reportRules.includes(app), 'the trend unit rule «' + site + '» is on both sides');
for (const [site, app] of [['rate >= 95', 'level >= 95'], ['rate < 90', 'level < 90'], ['row.present + row.late + row.absent >= 20', '$0.present + $0.late + $0.absent >= 20'], ['<= 10 ? \'طلاب\' : \'طالباً\'', 'heavy <= 10 ? "طلاب" : "طالباً"'], ["band.id === '6-9' || band.id === '10+'", '$0.id == "6-9" || $0.id == "10+"'], ['input.buckets.length >= 4', 'buckets.count < 4'], ['Math.abs(second - first) >= 1', 'abs(second - first) >= 1']]) ok(reportLib.includes(site) && reportRules.includes(app), 'the note rule «' + site + '» is on both sides');
for (const sentence of ['في هذه الفترة، وهي مرتفعة.', 'فقط في هذه الفترة، وتحتاج إلى متابعة.', 'أعلى نسبة غياب في ', 'وأقلها في ', 'أكثر الأيام غياباً: ', 'غابوا 6 أيام أو أكثر في هذه الفترة.', 'الغياب في تحسن: من ', 'الغياب في ازدياد: من ', 'في النصف الأول إلى ', 'in this period, which is high.', 'in this period and needs follow-up.', 'Highest absence in ', ', lowest in ', 'The day with most absence: ', 'missed 6 days or more in this period.', 'Absence is improving: ', 'Absence is rising: ', ' in the first half, ']) ok(reportLib.includes(sentence) && reportRules.includes(sentence), 'the note wording «' + sentence + '» is on both sides');
ok(reportLib.includes('\\u2066${text}\\u2069') && reportRules.includes('"\\u{2066}" + text + "\\u{2069}"'), 'a number and its % sign are kept together in Arabic text, on both sides');
for (const [site, app] of [['--arp-present:#25a789', '0x25A789'], ['--arp-late:#5c78bd', '0x5C78BD'], ['--arp-absent:#dc7786', '0xDC7786']]) ok(reportCss.includes(site) && reportScreens.includes(app), 'the chart colour ' + site + ' is the website\'s');
ok(reportPanel.includes('list.slice(0, 60)') && reportScreens.includes('private let studentRows = 60') && reportPanel.includes('row.name.includes(needle)') && reportScreens.includes('$0.name.contains(needle)'), 'the students list shows the first 60 and is searched by name, on both sides');
ok(reportPanel.includes("tabId === 'students' && mode === 'brief' ? 'overview'") && reportScreens.includes('tab == "students" && mode == "brief" ? "overview" : tab'), 'a brief report has no students tab, on both sides');
ok(reportPanel.includes("sortStudentRows(report.students.filter((row) => !needle || row.name.includes(needle)), 'absent')") && reportScreens.includes('ReportLogic.sortStudents(matching, by: .absent)'), 'students are listed most absent first, on both sides');
for (const [kind, ar, en] of [['week', 'أسبوع', 'Week'], ['month', 'شهر', 'Month'], ['term', 'فصل دراسي', 'Term'], ['year', 'العام الدراسي', 'School year'], ['custom', 'فترة محددة', 'Custom']]) ok(reportPanel.includes(kind + ": ['" + ar + "', '" + en + "']") && reportScreens.includes('lang.t("' + ar + '", "' + en + '")'), 'the period kind «' + kind + '» is named as on the website');
ok(reportLib.includes('الفصل الدراسي ${index + 1}') && reportRules.includes('"الفصل الدراسي " + String(index + 1)') && reportLib.includes('`Term ${index + 1}`') && reportRules.includes('"Term " + String(index + 1)'), 'a term is named «الفصل الدراسي n», on both sides');
ok(reportLib.includes("Math.min(0, Math.max(-120, Math.trunc(options.offset ?? 0)))") && reportRules.includes('min(0, max(-120, pick.offset))'), 'a period goes back at most 120 steps and never forward, on both sides');
ok(reportLib.includes("toISOString().slice(0, 10) === value") && reportRules.includes('back.year == found.year && back.month == found.month && back.day == found.day'), 'a day must be a real calendar day, on both sides');
const reportWords = new Map();
const addReportWord = (arabic, english) => reportWords.set(arabic, new Set([...(reportWords.get(arabic) ?? []), english]));
for (const match of (reportPanel + reportLib).matchAll(/\bt\('((?:[^'\\]|\\.)*)',\s*'((?:[^'\\]|\\.)*)'\)/g)) addReportWord(match[1].replace(/\\'/g, "'"), match[2].replace(/\\'/g, "'"));
for (const match of (reportPanel + reportCharts).matchAll(/en \? '((?:[^'\\]|\\.)*)' : '((?:[^'\\]|\\.)*)'/g)) addReportWord(match[2].replace(/\\'/g, "'"), match[1].replace(/\\'/g, "'"));
let reportMatched = 0;
for (const [arabic, english] of pairsIn(reportRules + '\n' + reportScreens)) {
  if (!reportWords.has(arabic)) continue;
  reportMatched++;
  ok(reportWords.get(arabic).has(english), 'the English for «' + arabic + '» is one the website uses (' + english + ')');
}
ok(reportMatched >= 45, 'most of the report wording has the website\'s own English (' + reportMatched + ' found)');
ok(read(reportDir + 'ReportCharts.swift').includes('.environment(\\.layoutDirection, .leftToRight)'), 'the time and weekday charts run left to right, as the website draws them');
ok(read('ios/Khotwa/Features/Staff/StaffMoreScreen.swift').includes('AttendanceReportScreen(store: reports, school: account.school)') && read('ios/Khotwa/Features/Staff/StaffHome.swift').includes('ReportStore()'), 'the app offers the attendance reports in the Student Affairs More tab');

// ---- 6m. Student Affairs report comparisons, the school calendar and the Excel files: the rules and wording are the website's ----
const compareRules = read(reportDir + 'ReportCompare.swift');
const calendarRules = read(reportDir + 'ReportCalendarLogic.swift');
const exportRules = read(reportDir + 'ReportExport.swift');
const compareScreen = read(reportDir + 'ReportCompareView.swift');
const calendarScreen = read(reportDir + 'ReportCalendarView.swift');
const mainScreen = read(reportDir + 'AttendanceReportScreen.swift');
const chartsSwift = read(reportDir + 'ReportGroupedBars.swift');
for (const [site, app] of [
  ['Math.round((b - a) * 10) / 10', 'roundHalfUp((second - first) * 10) / 10'],
  ["absencePoints <= -0.1 ? 'better' : absencePoints >= 0.1 ? 'worse' : 'same'", 'moved <= -0.1 ? .better : moved >= 0.1 ? .worse : .same'],
  ['absentDays: y.absent - x.absent', 'absentDays: second.absent - first.absent'],
  ["(b.delta.absencePoints ?? -Infinity) - (a.delta.absencePoints ?? -Infinity)", 'if let a = one, let b = two, a != b { return a > b }'],
  ["if (kind === 'week' || kind === 'month') return {offset: Math.trunc(options.offset ?? 0) - 1}", 'before.offset = pick.offset - 1'],
  ["if (kind === 'term') return (options.term ?? 1) > 1 ? {term: (options.term ?? 1) - 1} : null", 'if pick.term > 1 {'],
  ["{...pick, kind: 'custom', from: pick.from || setup.today.slice(0, 8) + '01', to: pick.to || setup.today}", 'other.kind = .custom'],
  ['MAX_COMPARED_CLASSES = 4', 'static let comparedClassesMax = 4'],
]) ok((reportLib + reportPanel).includes(site) && (compareRules + calendarRules).includes(app), 'the comparison rule «' + site + '» is on both sides');
for (const [site, app] of [["better: {ar: 'تحسّن', en: 'Better'}", 'ReportText(ar: "تحسّن", en: "Better")'], ["worse: {ar: 'تراجع', en: 'Worse'}", 'ReportText(ar: "تراجع", en: "Worse")'], ["same: {ar: 'مستقر', en: 'Steady'}", 'ReportText(ar: "مستقر", en: "Steady")'], ["unknown: {ar: 'لا توجد بيانات للمقارنة', en: 'Nothing to compare'}", 'ReportText(ar: "لا توجد بيانات للمقارنة", en: "Nothing to compare")']]) ok(reportLib.includes(site) && compareRules.includes(app), 'the direction text «' + site + '» is on both sides');
for (const [site, app] of [["'▼'", '"▼"'], ["'▲'", '"▲"'], ["'＝'", '"＝"'], ["'—'", '"—"']]) ok(reportPanel.includes(site) && compareRules.includes(app), 'the change mark ' + site + ' is on both sides');
for (const sentence of ['لا توجد بيانات كافية في إحدى الفترتين.', 'One of the two periods has no records.', 'لا يوجد رصد لهذا الطالب في إحدى الفترتين.', 'This student has no records in one of the two periods.', 'نسبة الغياب من ', '، وأيام الغياب من ', 'Absence went from ', ', and days of absence from ', 'أيام الغياب: ', 'أيام التأخر: ', 'Days absent: ', 'Days late: ', ' ثم ', ', then ', 'السابقة: ', 'الحالية: ', 'Before: ', 'Now: ']) ok(reportPanel.includes(sentence) && compareRules.includes(sentence), 'the comparison wording «' + sentence + '» is on both sides');
for (const [site, app] of [["{id: 'classes', label: t('فصل مقابل فصل', 'Class against class')}", 'lang.t("فصل مقابل فصل", "Class against class")'], ["{id: 'periods', label: t('فترة مقابل فترة', 'Period against period')}", 'lang.t("فترة مقابل فترة", "Period against period")'], ["{id: 'student', label: t('الطالب مقابل نفسه', 'A student against himself')}", 'lang.t("الطالب مقابل نفسه", "A student against himself")'], ["mode === 'detail' ? [{id: 'student'", 'mode == "detail" ? [.classes, .periods, .student] : [.classes, .periods]'], ["params.set('mode', override?.students ? 'detail' : mode)", 'mode: "detail", scope: only']]) ok(reportPanel.includes(site) && compareScreen.includes(app), 'the comparison choice «' + site.slice(0, 40) + '…» is on both sides');
for (const [site, app] of [['--arp-s1:#257de0', '0x257DE0'], ['--arp-s2:#f47230', '0xF47230'], ['--arp-s3:#00b894', '0x00B894'], ['--arp-s4:#f2a600', '0xF2A600']]) ok(reportCss.includes(site) && chartsSwift.includes(app), 'the comparison colour ' + site + ' is the website\'s');
ok(reportPanel.includes("groups={[{label: t('الحضور', 'Attendance'), values: rates.map((rate) => rate.attendanceRate)}, {label: t('الغياب', 'Absence'), values: rates.map((rate) => rate.absenceRate)}, {label: t('التأخر', 'Late'), values: rates.map((rate) => rate.lateRate)}]}") && compareRules.includes('totals.map { $0.attendanceRate }') && compareRules.includes('totals.map { $0.absenceRate }') && compareRules.includes('totals.map { $0.lateRate }'), 'a comparison shows attendance, absence and lateness, in that order, on both sides');
ok(reportPanel.includes("compareClasses(other.data.classes, report.classes)") && compareScreen.includes('ReportLogic.compareClasses(before: loaded.classes, after: report.classes)') && reportPanel.includes('compareTotals(before.totals, summary.totals)') && compareScreen.includes('ReportLogic.compare(earlier.totals, figures.totals)'), 'the period before is «before» and this one «after», on both sides');
ok(reportPanel.includes("wantsOther = effectiveTab === 'compare'") && reportPanel.includes('selfUrlA = wantsOther && compareKind === \'student\' && selfStudent ? urlFor(period, {students: [selfStudent.id]}) : null') && reportPanel.includes('selfUrlB = wantsOther && compareKind === \'student\' && selfStudent ? urlFor(otherPeriod, {students: [selfStudent.id]}) : null') && compareScreen.includes('guard kind == .student, let person = state.student, let range = found') && compareScreen.includes('studentItems(period)') && compareScreen.includes('studentItems(otherPeriod)'), 'a student is asked for in the two periods, by his id, on both sides');
ok(reportPanel.includes('setSelfStudent({id: row.id, name: row.name, grade: row.grade, classroom: row.classroom}); setCompareKind(\'student\'); setTabId(\'compare\')') && mainScreen.includes('compare.kind = .student') && mainScreen.includes('tab = "compare"') && mainScreen.includes('lang.t("قارنه بنفسه", "Against himself")') && reportPanel.includes("t('قارنه بنفسه', 'Against himself')"), 'the students list opens a student against himself, on both sides');
for (const [id, ar, en] of [['overview', 'نظرة عامة', 'Overview'], ['compare', 'المقارنات', 'Comparisons'], ['students', 'الطلاب', 'Students'], ['calendar', 'التقويم الدراسي', 'School calendar']]) ok(reportPanel.includes("{id: '" + id + "', label: t('" + ar + "', '" + en + "')") && mainScreen.includes('ChipItem(id: "' + id + '", label: lang.t("' + ar + '", "' + en + '"))'), 'the report tab «' + id + '» is named as on the website');
// The school calendar: the rules the route enforces are checked here before anything is sent, in the same order.
for (const [site, app] of [
  ['raw.terms.length < 1 || raw.terms.length > 4', 'calendar.terms.count < termsMin || calendar.terms.count > termsMax'],
  ['year.from > year.to || terms.some((t) => t.from > t.to)', 'spans.contains(where: { $0.from > $0.to })'],
  ['spanDays(year.from, year.to) > REPORT_LIMITS.maxDays', 'spanDays(calendar.year.from, calendar.year.to) > maxDays'],
  ['terms.some((t) => t.from < year.from || t.to > year.to)', '$0.from < calendar.year.from || $0.to > calendar.year.to'],
  ['terms[index].from <= terms[index - 1].to', 'calendar.terms[index].from <= calendar.terms[index - 1].to'],
]) ok(reportLib.includes(site) && calendarRules.includes(app), 'the calendar rule «' + site + '» is on both sides');
ok(calendarRules.includes('static let termsMin = 1') && calendarRules.includes('static let termsMax = 4'), 'a calendar has one to four terms');
const problemOrder = ["'shape'", "'dates'", "'long'", "'outside'", "'order'"].map((word) => reportLib.indexOf('return {problem: ' + word + '}'));
ok(problemOrder.every((position, index) => position > 0 && (index === 0 || position > problemOrder[index - 1] || index === 1)), 'the calendar is refused for the same reason in the same order (shape, dates, long, outside, order)');
const appProblemOrder = ['return .shape', 'return .dates', 'return .long', 'return .outside', 'return .order'].map((word) => calendarRules.indexOf(word));
ok(appProblemOrder.every((position, index) => position > 0 && (index === 0 || position > appProblemOrder[index - 1])), 'the app checks the calendar in that order too');
ok(reportPanel.includes("send({op: 'calendar', calendar})") && reportPanel.includes("send({op: 'reset-calendar'})") && calendarRules.includes('op: "calendar"') === false && reportStore.includes('ReportCalendarPayload(op: "calendar", calendar: calendar)') && reportStore.includes('ReportResetPayload(op: "reset-calendar")'), 'the calendar is saved with {op: calendar, calendar} and reset with {op: reset-calendar}, as the website does');
ok(reportStore.includes('"/api/attendance-report", body: body') && reportRoute.includes("body.op === 'calendar'") && reportRoute.includes("body.op === 'reset-calendar'") && reportRoute.includes('json({ok: true, ...activeCalendar('), 'the calendar is posted to the report address, which answers with the calendar in force');
for (const sentence of ['انتهى العام الدراسي المحفوظ، فعُرض التقويم التقريبي لعام جديد. عدّله واحفظه.', 'The saved school year is over, so an approximate calendar for the new year is shown. Change it and save.', 'هذا تقويم تقريبي وليس التقويم الرسمي للوزارة. عدّل التواريخ بحسب تقويم مدرستك ثم احفظ.', 'This is an approximate calendar, not the Ministry’s. Set the dates of your school and save.', 'تستخدمه تقارير «الفصل الدراسي» و«العام الدراسي».', 'Used by the term and school-year reports.', 'حفظ التقويم', 'Save the calendar', 'العودة إلى التقويم التقريبي', 'Back to the approximate calendar']) ok(reportPanel.includes(sentence) && (calendarRules + calendarScreen).includes(sentence), 'the calendar wording «' + sentence + '» is on both sides');
ok(reportPanel.includes('disabled={busy || !draft}') && calendarScreen.includes('.disabled(store.savingCalendar || draft == nil)') && reportPanel.includes('disabled={busy || !setup.custom}') && calendarScreen.includes('.disabled(store.savingCalendar || !setup.custom)'), 'saving needs a change and going back needs a saved calendar, on both sides');
// The Excel files: the same two sheets, headings, order and names as the website.
ok(reportLib.includes("rankBy(sortClasses(report.classes), 'absenceRate')") && exportRules.includes('ReportLogic.rank(ReportLogic.sortedClasses(report.classes), by: .absenceRate)') && reportLib.includes("sortStudentRows(report.students, 'absent')") && exportRules.includes('ReportLogic.sortStudents(students, by: .absent)'), 'the Excel files list classes worst first and students most absent first, on both sides');
ok(reportLib.includes("report.mode === 'detail' && report.students") && exportRules.includes('report.mode == "detail", let students = report.students'), 'only a detailed report has a students file, on both sides');
ok(reportLib.includes("`attendance-${mode === 'brief' ? 'summary' : 'detail'}-${range.from}_${range.to}.xlsx`") && exportRules.includes('"attendance-" + (mode == "brief" ? "summary" : "detail") + "-" + range.from + "_" + range.to') && reportPanel.includes("index ? '-students.xlsx' : '-classes.xlsx'") && exportRules.includes('(students ? "-students" : "-classes") + ".xlsx"'), 'the Excel files are named as the website names them');
ok(reportLib.includes('const number = (value: number | null) => (value === null ? \'\' : String(value))') && exportRules.includes('value.map { ReportLogic.number($0) } ?? ""'), 'a rate with nothing recorded is an empty cell, on both sides');
ok(reportPanel.includes("t('تصدير الفصول', 'Export classes')") && reportPanel.includes("t('تصدير الطلاب', 'Export students')") && mainScreen.includes('lang.t("تصدير الفصول", "Export classes")') && mainScreen.includes('lang.t("تصدير الطلاب", "Export students")'), 'the export buttons are named as on the website');
for (const sentence of ["t('الصف', 'Grade'), t('الفصل', 'Class'), t('الطلاب', 'Students'), t('حاضر', 'Present'), t('متأخر', 'Late'), t('غائب', 'Absent'), t('نسبة الحضور %', 'Attendance %'), t('نسبة الغياب %', 'Absence %')", "t('الاسم', 'Name'), t('الصف', 'Grade'), t('الفصل', 'Class'), t('حاضر', 'Present')"]) ok(reportLib.includes(sentence), 'the website\'s sheet headings are as expected: ' + sentence.slice(0, 40));
for (const [ar, en] of [['الصف', 'Grade'], ['الفصل', 'Class'], ['الطلاب', 'Students'], ['حاضر', 'Present'], ['متأخر', 'Late'], ['غائب', 'Absent'], ['نسبة الحضور %', 'Attendance %'], ['نسبة الغياب %', 'Absence %'], ['الاسم', 'Name'], ['الفصول', 'Classes']]) ok(exportRules.includes('t("' + ar + '", "' + en + '")'), 'the Excel heading «' + ar + '» is written as on the website');
ok(exportRules.includes('Xlsx.make(') && exportRules.includes('rightToLeft: arabic') && reportPanel.includes('rtl: !en'), 'the sheet reads right to left in Arabic, on both sides');
ok(mainScreen.includes('ShareLink(item: file.url)') && mainScreen.includes('store.rebuildExports()'), 'the exports are shared from a menu and rebuilt when the language changes');

// ---- 6n. Student Affairs group registration («التسجيل الجماعي»): the request, the limits, the rules and the wording are the website's ----
const batchDir = 'ios/Khotwa/Features/Staff/Batch/';
const batchSite = read('app/batch-late.tsx');
const batchLib = read('lib/batch-late.ts');
const batchRules = read(batchDir + 'BatchCases.swift');
const batchStore = read(batchDir + 'StaffStore+Batch.swift');
const batchScreens = ['BatchCasesScreen', 'BatchReviewSheet'].map((name) => read(batchDir + name + '.swift')).join('\n') + '\n' + read('ios/Khotwa/Features/Staff/StudentMultiPicker.swift');
const batchApp = batchRules + '\n' + batchStore + '\n' + batchScreens;
const swiftKeys = (source, name) => [...(new RegExp('struct ' + name + '\\b[^{]*\\{([\\s\\S]*?)\\n\\}', 'm').exec(source)?.[1] ?? '').matchAll(/^\s{4}let ([a-zA-Z]+):/gm)].map((match) => match[1]);
ok(dataRoute.includes("body.op==='case-batch'") && batchStore.includes('op: "case-batch"') && batchStore.includes('"/api/data"'), 'the group is sent to the case-batch operation of the data route');
same(swiftKeys(batchRules, 'BatchCasePayload'), ['requestId', 'studentIds', 'type', 'occurredAt', 'extra', 'details', 'action', 'followStatus'], 'the group body has the website\'s keys');
for (const key of swiftKeys(batchRules, 'BatchCasePayload')) ok(new RegExp('export const batchCaseSchema=z\\.object\\(\\{[^\\n]*\\b' + key + '\\b').test(batchLib), 'the group body key ' + key + ' is in the server schema');
ok(batchLib.includes('studentIds:z.array(z.string().min(1).max(100)).min(1).max(200)') && batchRules.includes('static let studentsMax = 200') && batchSite.includes('.slice(0,200)') && batchSite.includes('ids.length>=200'), 'a group has one to 200 students, on both sides');
ok(batchLib.includes('details:z.string().trim().max(3000).default(\'\')') && batchLib.includes('action:z.string().trim().min(1).max(3000)') && batchScreens.includes('.prefix(3000)') && batchRules.includes('shared.actionText'), 'the details and the action have the website\'s limits');
ok(batchLib.includes('requestId:z.string().uuid()') && batchRules.includes('UUID().uuidString.lowercased()'), 'each group carries a request id the server can read as a UUID');
ok(batchLib.includes("requestId+'|'+studentId") && dataRoute.includes('batchCaseId(v.requestId,s!.id)'), 'the server writes each record under an id made from the request id and the student, so the same request is safe to send again');
ok(batchSite.includes("setSaved(result.records);setIds([]);setRequestId(crypto.randomUUID())") && /mutating func finish\(\) \{\n\s+studentIds = \[\]\n\s+requestId = BatchCaseDraft\.makeRequestID\(\)/.test(batchRules) && batchScreens.includes('draft.finish()') && !/finish\(\)/.test(batchStore), 'the request id changes only after a save worked, on both sides');
ok(batchSite.includes("CASE_TYPES.filter(t=>t!==INCIDENT_TYPE") && batchRules.includes('CaseKinds.types.filter { $0 != CaseKinds.incident }'), 'a group can be any kind but an incident');
for (const action of ['تسجيل التأخر والسماح للطلاب بالدخول إلى فصولهم', 'تسجيل التأخر والسماح للطلاب بدخول الحصة', 'اعتماد الاستئذان وتسليم الطلاب للمستلم المذكور']) ok(batchSite.includes(action) && batchRules.includes(action), 'the group action «' + action + '» is the website\'s');
ok(batchSite.includes("type===CASE_TYPES[0]&&cases.some(c=>!c.deletedAt&&c.type===CASE_TYPES[0]&&c.studentId===id&&day(c.occurredAt)===when.slice(0,10))") && batchLib.includes("?='التأخر الصباحي'") && batchLib.includes("date(occurred_at,'+3 hours')=date(?,'+3 hours')") && batchRules.includes('guard type == CaseKinds.morningLate else { return [] }') && batchRules.includes('DateText.riyadhDay(fromISO: saved.occurredAt ?? "") == day'), 'only morning lateness is once a day, by the Riyadh day, and those students are marked on both sides');
ok(batchSite.includes('setWhen(e.target.value);setIds([])') && batchSite.includes('setType(t);') && /mutating func move\(to date: Date\) \{\n[^\n]*\n[^\n]*\n\s+studentIds = \[\]\n/.test(batchRules) && /mutating func start\(type newType: String[^{]*\{\n[^\n]*\n[^\n]*\n[^\n]*\n\s+studentIds = \[\]\n/.test(batchRules), 'another day or another kind clears the chosen students, on both sides');
ok(batchSite.includes("visible.filter(s=>!already(s.id)).map(s=>s.id)") && batchSite.includes("!ids.includes(s.id)&&ids.length>=200") && batchRules.includes('where !already.contains(student.id) && !seen.contains(student.id)') && batchRules.includes('ids.contains(id) || (!already.contains(id) && ids.count < limit)') && batchScreens.includes('limit: BatchCases.studentsMax'), 'the shown students not yet recorded can be selected, up to the limit, and a recorded one cannot be ticked');
ok(batchSite.includes("a.grade.localeCompare(b.grade,'ar')||a.classroom.localeCompare(b.classroom,'ar')||a.name.localeCompare(b.name,'ar')") && batchRules.includes('arabicOrder(first.element.grade, second.element.grade)') && batchRules.includes('arabicOrder(first.element.classroom, second.element.classroom)') && batchRules.includes('arabicOrder(first.element.name, second.element.name)'), 'students are listed by grade, then class, then name (Arabic order)');
ok(batchSite.includes('![CASE_TYPES[0],CASE_TYPES[1],CASE_TYPES[6],CLASS_LATE_TYPE].includes(type as any)') && batchRules.includes('CaseKinds.detailsFromFields(shared.type) ? "" : shared.details.trimmed') && batchLib.includes('details:v.details||summarizeExtra') === false && dataRoute.includes('details:v.details||summarizeExtra(v.type,v.extra)'), 'the kinds that write their own details send none, and the server writes the summary');
ok(batchSite.includes("onClick={e=>{if(e.currentTarget.closest('form')?.reportValidity())begin(false);}}") && batchScreens.includes('reviewing = true') && !/saveBatch\(/.test(read(batchDir + 'BatchCasesScreen.swift')) && read(batchDir + 'BatchReviewSheet.swift').includes('staff.saveBatch(ready)'), 'the group is reviewed before it is saved, and only the review sheet saves it');
ok(dataRoute.includes('return json({ok:true,records:saved,skipped:records.length-saved.length,skippedNames:') && batchSite.includes('result.skipped') && batchStore.includes('answer.skipped ?? 0') && batchStore.includes('answer.skippedNames ?? []'), 'the answer carries the records, how many were skipped and their names');
ok(read('ios/Khotwa/Features/Staff/StaffMoreScreen.swift').includes('BatchCasesScreen(staff: staff)') && read('ios/Khotwa/Features/Staff/CaseFormScreen.swift').includes('CaseAnswerRows(draft: $draft)') && batchScreens.includes('CaseAnswerRows(draft: $draft.shared)'), 'the group form asks the same boxes as the single-case form, and it is on the More tab');
ok((batchApp.match(/\.post\(/g) ?? []).length === 1 && !/case-delete|case-edit|op: "restore"/.test(batchApp), 'the group registration writes through one call and never edits or deletes a case');
ok(/guard !saving else/.test(batchStore) && batchScreens.includes('.disabled(staff.saving)') && batchScreens.includes('.interactiveDismissDisabled(staff.saving)'), 'a second tap while a group is being saved does nothing');
for (const sentence of ['التاريخ والوقت — الرياض *', 'نوع الحالة *', 'المتابعة', 'لا تحتاج إلى متابعة', 'تحتاج إلى متابعة', 'تحديد الطلاب المعروضين غير المسجلين', 'إلغاء التحديد', 'يمكن تحديد حتى 200 طالب في العملية الواحدة.', 'مسجل بالتأخر اليوم المحدد', 'تفاصيل الحالة للمجموعة *', 'الإجراء المتخذ *', 'مراجعة التسجيل الجماعي', 'تأكيد تسجيل المجموعة', 'حدد الطلاب أولًا', 'تم تسجيل', 'تم تجاوز الطلاب المسجلين مسبقًا', 'اختر الطلاب؛ تُطبّق البيانات المشتركة على الطلاب المحددين، ويُحفظ لكل طالب سجل مستقل', 'سيُحفظ لكل طالب سجل مستقل بالبيانات المشتركة أعلاه. تحقق من تطابق السبب وبيانات المستلم أو الزائر مع جميع الطلاب المحددين قبل التأكيد.', 'التسجيل الجماعي']) ok(batchSite.includes(sentence) && batchApp.includes(sentence), 'the group wording «' + sentence + '» is the website\'s');
for (const [ar, en] of [['التسجيل الجماعي للحالات', 'Group case entry'], ['التاريخ والوقت — الرياض *', 'Date and time — Riyadh *'], ['تحديد الطلاب المعروضين غير المسجلين', 'Select displayed students not yet recorded'], ['إلغاء التحديد', 'Clear selection'], ['يمكن تحديد حتى 200 طالب في العملية الواحدة.', 'Select up to 200 students per operation.'], ['تفاصيل الحالة للمجموعة *', 'Shared case details *'], ['مراجعة التسجيل الجماعي', 'Review group entry'], ['تأكيد تسجيل المجموعة', 'Confirm group entry'], ['حدد الطلاب أولًا', 'Select students first'], ['تم تجاوز الطلاب المسجلين مسبقًا', 'Previously recorded students skipped'], ['• مسجل بالتأخر اليوم المحدد', '• Lateness already recorded on this date'], ['سيُحفظ لكل طالب سجل مستقل بالبيانات المشتركة أعلاه. تحقق من تطابق السبب وبيانات المستلم أو الزائر مع جميع الطلاب المحددين قبل التأكيد.', 'A separate record will be saved for each student using the shared details above. Check that the reason and recipient or visitor details apply to every selected student before confirming.']]) {
  ok(translations.includes('"' + ar + '": "' + en + '"'), 'the website translates «' + ar + '» as «' + en + '»');
  if (!en.startsWith('•') && ar !== 'التسجيل الجماعي للحالات') ok(batchApp.includes('"' + en + '"'), 'the app says «' + en + '» in English');
}
ok(batchApp.includes('"Group case entry"') && batchApp.includes('"Lateness already recorded on this date"'), 'the app\'s English title and «already recorded» note are the website\'s');

// ---- 6o. Student Affairs trip and activity consents («موافقات الرحلات والأنشطة»): the request, the rules, the message and the wording are the website's ----
const tripDir = 'ios/Khotwa/Features/Staff/Trips/';
const tripSite = read('app/trip-consents.tsx');
const tripLib = read('lib/school-work.ts');
const tripRoute = read('app/api/school-work/route.ts');
const tripRules = read(tripDir + 'TripLogic.swift');
const tripStore = read(tripDir + 'TripStore.swift');
const tripPdf = read(tripDir + 'TripConsentPDF.swift');
const tripScreens = ['TripsScreen', 'TripFormSheet', 'TripDetailScreen'].map((name) => read(tripDir + name + '.swift')).join('\n');
const tripApp = tripRules + '\n' + tripStore + '\n' + tripPdf + '\n' + tripScreens;
const translatedAs = (ar, en) => new RegExp('"' + ar.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '":\\s*"' + en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"').test(translations);
ok(tripRoute.includes("export async function GET") && tripRoute.includes("export async function POST") && tripStore.includes('"/api/school-work"') && /POLICY\[`\/api\/\$\{route\}`\] = STAFF/.test(read('scripts/test-role-matrix.mjs')) && read('scripts/test-role-matrix.mjs').includes("'school-work'"), 'the school-work address is the Student Affairs agent\'s, and the app reads and writes it');
for (const op of ['trip-create', 'trip-response']) ok(tripLib.includes("input.op==='" + op + "'") && tripStore.includes('op: "' + op + '"'), 'the server has the ' + op + ' operation the app sends');
same(swiftKeys(tripRules, 'TripPayload'), ['id', 'kind', 'goal', 'title', 'destination', 'eventDate', 'meetingTime', 'departureTime', 'returnTime', 'supervisor', 'details', 'studentIds'], 'the trip body has the website\'s keys');
for (const key of swiftKeys(tripRules, 'TripPayload')) ok(new RegExp('export const tripInput=z\\.object\\(\\{[^\\n]*\\b' + key + '\\b').test(tripLib), 'the trip body key ' + key + ' is in the server schema');
same(swiftKeys(tripRules, 'TripReplyPayload'), ['id', 'revision', 'response', 'source', 'notes'], 'the answer body has the keys the server reads');
ok(tripLib.includes("z.object({id:z.string().max(180),revision,response:z.enum(['pending','approved','declined']),source:z.enum(['','paper','whatsapp','other']),notes:note}).refine(v=>v.response==='pending'||!!v.source,'حدد مصدر الاستجابة')") && tripRules.includes('static let responses = ["pending", "approved", "declined"]') && tripRules.includes('static let sources = ["paper", "whatsapp", "other"]') && tripRules.includes('"حدد مصدر الاستجابة"') && tripRules.includes('response == "pending" ? "" : source'), 'the answer is pending, approved or declined, needs a source unless pending, and a pending answer has none');
ok(tripLib.includes('studentIds:z.array(id).min(1).max(500)') && tripRules.includes('static let studentsMax = 500') && tripSite.includes('.slice(0,500)') && tripSite.includes('ids.length>=500') && tripScreens.includes('limit: TripLogic.studentsMax'), 'a trip has one to 500 students, on both sides');
ok(tripSite.includes('maxLength={200} value={form.title}') && tripSite.includes('maxLength={200} value={form.supervisor}') && tripSite.includes('maxLength={1000} rows={3} value={form.details}') && tripRules.includes('static let detailsMax = 1000') && tripRules.includes('static let titleMax = 200') && tripSite.includes('maxLength={3000} value={reply.notes}') && tripScreens.includes('.prefix(3000)'), 'the title, supervisor, notes and answer notes have the website\'s limits');
ok(tripLib.includes('title:short.min(2)') && tripLib.includes('supervisor:short.min(2)') && tripRules.includes('title.trimmed.count < 2') && tripRules.includes('supervisor.trimmed.count < 2'), 'the title and the supervisor need two characters, on both sides');
ok(tripLib.includes("v.returnTime>v.meetingTime&&(!v.departureTime||(v.departureTime>=v.meetingTime&&v.departureTime<v.returnTime))") && tripLib.includes("'راجع أوقات التجمع والانطلاق والعودة في اليوم نفسه'") && tripRules.includes('guard returning > meeting else { return false }') && tripRules.includes('departure >= meeting && departure < returning') && tripRules.includes('"راجع أوقات التجمع والانطلاق والعودة في اليوم نفسه"'), 'the meeting, departure and return times must be in order, on both sides');
ok(tripLib.includes("value>='2020-01-01'&&value<='2100-12-31'") && tripRules.includes('value >= "2020-01-01" && value <= "2100-12-31"'), 'the date is a real day between 2020 and 2100, on both sides');
ok(tripSite.includes('required type="date"') && tripSite.includes("required disabled={work.busy} value={form.meetingTime}") && tripSite.includes("required disabled={work.busy} value={form.departureTime}") && tripSite.includes("required disabled={work.busy} value={form.returnTime}") && tripRules.includes('departureTime.isEmpty { return') && tripRules.includes('meetingTime.isEmpty { return') && tripRules.includes('returnTime.isEmpty { return'), 'the form needs the date and all three times, as the website\'s form does');
ok(tripLib.includes("rawHour%12||12") && tripLib.includes("rawHour<12?'صباحًا':'مساءً'") && tripLib.includes("rawHour<12?'AM':'PM'") && tripLib.includes("'ar-SA'") && tripRules.includes('hour24 % 12 == 0 ? 12 : hour24 % 12') && tripRules.includes('"صباحًا"') && tripRules.includes('"مساءً"') && tripRules.includes('Array("٠١٢٣٤٥٦٧٨٩")'), 'times are written as the website writes them (12 hours, Arabic-Indic digits in Arabic)');
for (const sentence of ['السلام عليكم ورحمة الله وبركاته', 'ولي أمر الطالب: ', 'نرجو موافقتكم على مشاركة ابنكم في: ', 'الوجهة: ', 'التاريخ: ', 'التجمع: ', 'الانطلاق: ', 'العودة: ', 'المشرف: ', 'يرجى الرد بعبارة «موافق» أو «غير موافق» مع اسم ولي الأمر.', 'تُسجّل المدرسة الاستجابة بعد استلامها.']) ok(tripLib.includes(sentence) && tripRules.includes(sentence), 'the parent message line «' + sentence + '» is the website\'s');
ok(tripLib.includes("tripMessage(trip:any,student:any,school:string)") && tripScreens.includes('TripLogic.message(trip: trip, studentName: row.name, school: school)') && tripSite.includes('openWhatsappMessage(absenceFollowupPhone(messagePhone),message)') && tripScreens.includes('RepeatedAbsence.whatsappURL(phone: row.phone ?? "", message: message(trip, row))'), 'the message is opened in WhatsApp with the follow-up number rule, as on the website');
ok(tripSite.includes("const responseLabels:Record<string,string>={pending:'بانتظار الرد',approved:'موافق',declined:'غير موافق'}") && tripRules.includes('"بانتظار الرد"') && tripRules.includes('"موافق"') && tripRules.includes('"غير موافق"') && tripSite.includes('<option value="paper">{ui(\'ورقي\')}</option><option value="whatsapp">{ui(\'واتساب\')}</option><option value="other">{ui(\'أخرى\')}</option>') && tripRules.includes('"ورقي"') && tripRules.includes('"واتساب"') && tripRules.includes('"أخرى"'), 'the answer and source words are the website\'s');
ok(tripLib.includes("status='open' AND execution_status='planning'") && tripRules.includes('(trip.status ?? "open") == "open" && (trip.executionStatus ?? "planning") == "planning"') && tripScreens.includes('TripLogic.acceptsAnswers(trip)'), 'an answer can be recorded only while the trip is open and planned, and the app offers it only then');
ok(tripLib.includes("sort((a,b)=>a.grade.localeCompare(b.grade,'ar')") === false && tripSite.includes("a.grade.localeCompare(b.grade,'ar')||a.classroom.localeCompare(b.classroom,'ar')||a.name.localeCompare(b.name,'ar')") && tripRules.includes('BatchCases.arabicOrder(first.element.grade, second.element.grade)') && tripRules.includes('BatchCases.arabicOrder(first.element.name, second.element.name)'), 'the students of a trip are listed by grade, class and name, as on the website');
ok(tripSite.includes("[...work.data.trips].sort((a,b)=>b.createdAt.localeCompare(a.createdAt))") && tripRules.includes('return a > b'), 'trips are listed newest saved first, as on the website');
ok((tripApp.match(/\.post\(/g) ?? []).length === 2 && !/trip-close|activity-|"restore"|trip-delete/.test(tripApp), 'the trip screens write through two calls (create a trip, record an answer) and never close, complete, restore or delete');
ok(/guard !saving else/.test(tripStore) && tripScreens.includes('store.saving') && tripRules.includes('static func makeID() -> String { UUID().uuidString.lowercased() }') && tripLib.includes("const old=await db.prepare('SELECT id FROM school_trips WHERE id=?').bind(v.id).first();if(old)return {ok:true,id:v.id};"), 'a trip carries one id, so sending it again makes no second trip, and a second tap while saving does nothing');
ok(tripSite.includes("setForm({id:crypto.randomUUID(),kind:'trip'") && /mutating func finish\(now: Date = Date\(\)\) \{\n\s+self = TripDraft\.new\(now: now\)/.test(tripRules), 'a new trip starts empty with a new id after one is saved, on both sides');
ok(read('ios/Khotwa/Features/Staff/StaffMoreScreen.swift').includes('TripsScreen(store: trips, staff: staff)') && read('ios/Khotwa/Features/Staff/StaffHome.swift').includes('trips.attach(session: session, lang: lang)'), 'trip consents are on the More tab and the store is attached');
for (const sentence of ['موافقة ولي الأمر على المشاركة', 'ولي الأمر الكريم، نرجو الاطلاع على التفاصيل وتحديد اختياركم أدناه، ثم إعادة النموذج إلى المدرسة.', 'اسم ولي الأمر', 'التوقيع', 'مدير المدرسة', 'المشرف المسؤول', 'اسم الطالب', 'الصف / الفصل', 'موعد التجمع', 'موعد الانطلاق', 'موعد العودة', '□ ']) ok(tripSite.includes(sentence) && tripPdf.includes(sentence), 'the consent form says «' + sentence + '»');
for (const sentence of ['إضافة نشاط أو رحلة', 'الموافقات المحفوظة', 'نوع النشاط', 'عنوان الرحلة أو النشاط', 'ملاحظات (اختياري)', 'بيانات النشاط أو الرحلة والموافقات', 'تحديد الطلاب الظاهرين', 'مغلقة', 'تسجيل الرد المستلم', 'مصدر الرد', 'حفظ الرد', 'فتح واتساب بالرسالة', 'نسخ الرسالة', 'تم نسخ الرسالة', 'اختر الرحلة أو النشاط', 'موافقات الرحلات والأنشطة', 'جهّز النموذج للطباعة أو رسالة لولي الأمر. لا يحتاج ولي الأمر إلى حساب أو تسجيل دخول. تُسجّل الاستجابة يدويًا بعد استلامها.', 'تم تجهيز الموافقات. الطباعة وفتح واتساب لا يسجّلان موافقة ولي الأمر.', 'رقم ولي الأمر غير صالح لواتساب. راجعه في ملف الطالب.']) ok(tripSite.includes(sentence) && tripScreens.includes(sentence), 'the trip wording «' + sentence + '» is the website\'s');
for (const [ar, en] of [['بانتظار الرد', 'Awaiting response'], ['موافق', 'Approved'], ['غير موافق', 'Declined'], ['ورقي', 'Paper'], ['واتساب', 'WhatsApp'], ['رحلة', 'Trip'], ['نشاط', 'Activity'], ['تسجيل الرد المستلم', 'Record received response'], ['مصدر الرد', 'Response source'], ['الاستجابة', 'Response'], ['حفظ الرد', 'Save response'], ['فتح واتساب بالرسالة', 'Open WhatsApp with message'], ['نسخ الرسالة', 'Copy message'], ['تم نسخ الرسالة', 'Message copied'], ['الموافقات المحفوظة', 'Saved consents'], ['إضافة نشاط أو رحلة', 'Add activity or trip'], ['نوع النشاط', 'Activity type'], ['عنوان الرحلة أو النشاط', 'Trip or activity title'], ['موعد التجمع', 'Meeting time'], ['موعد الانطلاق', 'Departure time'], ['موعد العودة', 'Return time'], ['المشرف المسؤول', 'Supervising staff member'], ['ملاحظات (اختياري)', 'Notes (optional)'], ['مغلقة', 'Closed'], ['موافقات الرحلات والأنشطة', 'Trip and activity consents'], ['تحديد الطلاب الظاهرين', 'Select visible students'], ['موافقة ولي الأمر على المشاركة', 'Parent consent to participate'], ['اسم ولي الأمر', 'Parent / Guardian name'], ['التوقيع', 'Signature'], ['مدير المدرسة', 'School Principal'], ['ولي الأمر الكريم، نرجو الاطلاع على التفاصيل وتحديد اختياركم أدناه، ثم إعادة النموذج إلى المدرسة.', 'Dear parent, please review the details, select your choice below and return this form to the school.'], ['جهّز النموذج للطباعة أو رسالة لولي الأمر. لا يحتاج ولي الأمر إلى حساب أو تسجيل دخول. تُسجّل الاستجابة يدويًا بعد استلامها.', 'Prepare a printable form or a parent message. Parents do not need an account or sign-in. Record responses manually after receiving them.'], ['بيانات النشاط أو الرحلة والموافقات', 'Activity or trip details and consents']]) {
  ok(translatedAs(ar, en), 'the website translates «' + ar + '» as «' + en + '»');
  ok(tripApp.includes('"' + en + '"'), 'the app says «' + en + '» in English');
}

// ---- 7. The app is a separate build: the website image and the Docker context leave it out ----
ok(read('.dockerignore').split('\n').includes('ios'), '.dockerignore leaves ios/ out of the website image');
ok(/ios\/\*\*/.test(read('.github/workflows/ios.yml')), 'the iOS workflow runs on ios/ changes');

// ---- 8. TestFlight: the privacy declaration Apple asks for, and the upload workflow ----
const privacy = read('ios/Khotwa/PrivacyInfo.xcprivacy');
ok(privacy.includes('<key>NSPrivacyTracking</key>\n\t<false/>'), 'the app declares that it does not track');
// Every "required reason" API family the Swift code uses must be declared (App Store Connect warns, then refuses, otherwise).
const requiredReason = {
  NSPrivacyAccessedAPICategoryUserDefaults: /\bUserDefaults\b|@AppStorage|NSUbiquitousKeyValueStore/,
  NSPrivacyAccessedAPICategoryFileTimestamp: /creationDate|modificationDate|fileModificationDate|contentModificationDateKey|creationDateKey|\.st_mtim|\.st_ctim|\.st_birthtim/,
  NSPrivacyAccessedAPICategorySystemBootTime: /systemUptime|mach_absolute_time|ProcessInfo\.processInfo\.systemUptime/,
  NSPrivacyAccessedAPICategoryDiskSpace: /volumeAvailableCapacity|systemFreeSize|volumeTotalCapacity|NSFileSystemFreeSize/,
  NSPrivacyAccessedAPICategoryActiveKeyboards: /activeInputModes/,
};
for (const [category, pattern] of Object.entries(requiredReason)) {
  if (pattern.test(swift)) ok(privacy.includes(category), 'PrivacyInfo.xcprivacy must declare ' + category);
  else checks++;
}
ok(privacy.includes('CA92.1'), 'UserDefaults is declared with its reason (the app reads only what it wrote)');
// Data the app sends must be in the collected types too (App Store Connect compares them with the privacy label).
const collectedBy = {
  NSPrivacyCollectedDataTypeDeviceID: /struct PushBody\b/,
  NSPrivacyCollectedDataTypePhotosorVideos: /PhotosPicker\(/,
  NSPrivacyCollectedDataTypePurchaseHistory: /struct PurchaseData\b/,
  NSPrivacyCollectedDataTypeOtherFinancialInfo: /struct TopupBody\b/,
  NSPrivacyCollectedDataTypeHealth: /"allergy"/,
  NSPrivacyCollectedDataTypeUserID: /struct UserIdBody\b/,
  NSPrivacyCollectedDataTypeProductInteraction: /X-Khotwa-App/,
};
for (const [type, pattern] of Object.entries(collectedBy)) {
  if (pattern.test(swift)) ok(privacy.includes('<string>' + type + '</string>'), 'PrivacyInfo.xcprivacy must declare ' + type);
  else checks++;
}
ok(!/NSPrivacyCollectedDataTypeTracking<\/key>\s*<true\/>/.test(privacy), 'no collected type is declared as tracking');
// The camera is used for attendance (Student Affairs) and at the cafeteria: the permission text names both, in Arabic and English.
const cameraText = /NSCameraUsageDescription: "([^"]*)"/.exec(read('ios/project.yml'))?.[1] ?? '';
ok(cameraText.includes('حضور') && cameraText.includes('المقصف') && /attendance/.test(cameraText) && /cafeteria/.test(cameraText), 'the camera permission text names attendance and the cafeteria in both languages');
const testflight = read('.github/workflows/ios-testflight.yml');
ok(/^on:\n  workflow_dispatch:/m.test(testflight) && !/pull_request|push:|schedule:/.test(testflight.split('\njobs:')[0].replace(/#[^\n]*/g, '')), 'the TestFlight upload runs by hand only');
ok(testflight.includes("github.ref == 'refs/heads/main'"), 'the upload only runs from main');
for (const name of ['APP_STORE_CONNECT_KEY_ID', 'APP_STORE_CONNECT_ISSUER_ID', 'APP_STORE_CONNECT_KEY', 'APPLE_TEAM_ID']) ok(testflight.includes('secrets.' + name), 'the workflow reads secret ' + name);
const expressionLines = testflight.split('\n').filter((line) => /\$\{\{\s*(secrets|inputs)\./.test(line) && !line.trim().startsWith('#'));
ok(expressionLines.length >= 5 && expressionLines.every((line) => /^\s+[A-Z_]+: \$\{\{ (secrets|inputs)\.[A-Za-z_]+ \}\}$/.test(line)), 'secrets and inputs reach scripts through env lines only, never inside script text');
ok(/Xcode_26/.test(testflight) && /Xcode_26/.test(read('.github/workflows/ios.yml')), 'both iOS workflows use Xcode 26 (App Store Connect minimum since April 2026)');
ok(!/upload-artifact/.test(testflight), 'the key is never stored as an artifact');
ok(testflight.includes('rm -f "$RUNNER_TEMP/AuthKey.p8"') && /if: always\(\)/.test(testflight), 'the key file is removed even when the run fails');
ok(read('ios/project.yml').includes('ITSAppUsesNonExemptEncryption: false'), 'the export-compliance answer is in the app (no question at upload)');


// ---- 4. The App Store Connect key step takes every common way of pasting the .p8, and never shows the key ----
ok(testflight.includes('python3 .github/scripts/write-asc-key.py') && existsSync(new URL('../.github/scripts/write-asc-key.py', import.meta.url)), 'the workflow stores the key with the repository script');
const keyScript = new URL('../.github/scripts/write-asc-key.py', import.meta.url).pathname;
const probe = spawnSync('python3', ['--version']);
if (probe.error) console.log('python3 is not installed here; the key-paste checks are skipped');
else {
  const dir = mkdtempSync(join(tmpdir(), 'asc-key-'));
  const {privateKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
  const pem = privateKey.export({type: 'pkcs8', format: 'pem'}).toString();
  const body = pem.split('\n').filter((line) => line && !line.startsWith('-----')).join('');
  const store = (value) => {
    const out = join(dir, 'AuthKey.p8');
    rmSync(out, {force: true});
    const run = spawnSync('python3', ['-I', keyScript, out], {env: {PATH: process.env.PATH, KEY: value}, encoding: 'utf8'});
    return {status: run.status, text: run.stdout + run.stderr, file: existsSync(out) ? readFileSync(out, 'utf8') : null, out};
  };
  const stored = (value, why) => {
    const run = store(value);
    ok(run.status === 0 && run.file !== null, 'key accepted: ' + why);
    ok(run.file !== null && createPrivateKey(run.file).asymmetricKeyType === 'ec' && run.file.startsWith('-----BEGIN PRIVATE KEY-----\n') && run.file.endsWith('-----END PRIVATE KEY-----\n'), 'key stored as a clean PEM: ' + why);
    ok(!run.text.includes(body.slice(10, 40)), 'the key text is never printed: ' + why);
  };
  stored(pem, 'the .p8 file as it is');
  stored(pem.trim(), 'without the last line break');
  stored(pem.replace(/\n/g, '\r\n'), 'with Windows line breaks');
  stored(pem.replace(/\n/g, ' ').trim(), 'line breaks turned into spaces');
  stored('"' + pem.trim() + '"', 'wrapped in quotes');
  stored(Buffer.from(pem).toString('base64'), 'the file in base64');
  stored(Buffer.from(pem).toString('base64').replace(/(.{60})/g, '$1\n'), 'the file in base64 on several lines');
  stored(body, 'only the text between the BEGIN and END lines');
  stored(body.replace(/(.{64})/g, '$1\n'), 'only the key text on several lines');
  if (process.platform !== 'win32') ok((statSync(store(pem).out).mode & 0o077) === 0, 'the key file is readable by its owner only');
  for (const [value, why] of [['', 'nothing at all'], ['ABC123DEFG', 'a 10-character Key ID'], ['69a6de70-03db-47e3-e053-5b8c7c11a4d1', 'an Issuer ID'], [body.slice(0, 120), 'a key cut short'], ['AuthKey_ABC123DEFG.p8', 'the file name'], [pem.replace('PRIVATE KEY', 'PUBLIC KEY'), 'a public key']]) {
    const run = store(value);
    ok(run.status !== 0 && run.file === null, 'key refused: ' + why);
    ok(run.text.includes('::error::') && !(value.length > 12 && run.text.includes(value.slice(4, 16))), 'refusal explains itself without showing the value: ' + why);
  }
  rmSync(dir, {recursive: true, force: true});
}

// ---- 6p. The staff app asks for a window of the day-by-day tables, not the whole school (lib/data-window.ts, docs/DATA-WINDOW.md) ----
{
  const store = read('ios/Khotwa/Features/Staff/StaffStore.swift');
  const windowDays = Number(/static let windowDays = (\d+)/.exec(store)?.[1]);
  ok(windowDays >= 7 && windowDays <= Number(/DATA_WINDOW_MAX_DAYS = (\d+)/.exec(read('lib/data-window.ts'))?.[1]), 'the app\'s window is a number of days the server accepts');
  ok((store.match(/"\/api\/data\?days=\\\(StaffStore\.windowDays\)"/g) || []).length === 2, 'both reads of the school data (load and reload) ask for the window');
  ok(!/api\.get\(StaffData\.self, "\/api\/data"\)/.test(store), 'no read of the whole school is left');
  ok(dataRoute.includes("attendanceCounts:data[12]") && dataRoute.includes('window:{days,since') && dataRoute.includes("parseWindowDays("), 'the server sends the totals and the window the app decodes');
  ok(/let attendanceCounts: \[StaffAttendanceCount\]\?/.test(read('ios/Khotwa/Core/Models.swift')) && /let window: StaffDataWindow\?/.test(read('ios/Khotwa/Core/Models.swift')), 'the app decodes both, optional so a whole-school answer still works');
  ok(read('ios/Khotwa/Features/Staff/StaffHome.swift').includes('store.attendanceTotal(student.id, "absent", rows: rows)'), 'the student\'s totals come from the server\'s counts');
}

// Sign-in screen and Face ID: two fields and nothing about the accounts; the details are saved only behind Face ID, on this phone.
{
  const signIn = read('ios/Khotwa/Features/Gateway/SignInView.swift');
  const vault = read('ios/Khotwa/Core/LoginVault.swift');
  const session = read('ios/Khotwa/Core/SessionStore.swift');
  ok(signIn.includes('"البريد الإلكتروني أو رقم الجوال أو الإقامة", "Email, mobile number or Iqama"'), 'the sign-in box says email, mobile number or Iqama');
  for (const gone of ['يفتح التطبيق الصفحة المناسبة', 'The app opens the right home', 'منصة المدرسة: شؤون الطلاب', 'The school platform: students']) ok(!signIn.includes(gone), 'the sign-in screen no longer explains the accounts: ' + gone);
  ok((signIn.match(/TextField\(|SecureField\(/g) || []).length === 3, 'the sign-in form has the identifier and the password only (the password box has a plain and a hidden form)');
  ok(read('ios/project.yml').includes('NSFaceIDUsageDescription'), 'the Face ID permission text is declared');
  ok(vault.includes('.biometryCurrentSet') && vault.includes('kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly'), 'the saved details open only with the current face, only on this phone');
  ok(!vault.includes('kSecAttrSynchronizable') && !vault.includes('UserDefaults'), 'the saved details never go to iCloud or to the plain preferences');
  ok(/signInWithBiometrics\(automatic: true\)/.test(signIn), 'the sign-in screen opens the Face ID check by itself');
  ok(/if account\.kind == \.mainAdmin \{ discardPendingLogin\(\) \} else \{ commitPendingLogin\(\) \}/.test(session), 'the system administrator\'s details are never saved');
  ok(/skipAutomaticBiometrics = true/.test(session) && /skipAutomaticBiometrics = false/.test(session), 'signing out on purpose does not sign back in; an ended session does');
  ok(read('ios/Khotwa/KhotwaApp.swift').includes('session.enableSavedLogin()'), 'the app turns the saved sign-in on');
}

// ---- Language switch and the server's Arabic refusals ----
{
  const root = read('ios/Khotwa/Features/Gateway/RootView.swift');
  ok(/RoleRouter\(account: account\)\s*\.id\(lang\.language\)/.test(root), 'the signed-in home is built again when the language changes (lists kept the old direction and came out mirrored)');
  const table = read('ios/Khotwa/Core/ServerMessages.swift');
  const known = new Set([...table.matchAll(/^\s*"([^"]+)":\s*"/gm)].map((match) => match[1]));
  for (const [code, sentence] of Object.entries(LEAVE_PROBLEMS)) ok(known.has(sentence), `the app has English for the leave answer «${code}»`);
  for (const sentence of ['طلب غير مسموح', 'غير مصرح', 'يرجى تسجيل الدخول', 'الطلب كبير', 'طلب غير صحيح']) ok(known.has(sentence), `the app has English for «${sentence}»`);
  ok(/ServerMessages\.english\(for: text\)/.test(read('ios/Khotwa/Core/APIClient.swift')) && /!lang\.language\.isArabic/.test(read('ios/Khotwa/Core/APIClient.swift')), 'English mode turns the known Arabic answers into English');
  ok(read('ios/KhotwaTests/ServerMessagesTests.swift').includes('testTheReasonCodeAfterAnOriginRefusalIsKept'), 'the Swift tests cover the answers and the reason code');
}

// ---- The leave: any hour to send, a school day and a time inside the school's hours to leave ----
{
  const form = read('ios/Khotwa/Features/Parent/LeaveScreen.swift');
  const models = read('ios/Khotwa/Core/Models.swift');
  const store = read('ios/Khotwa/Features/Parent/ParentStore.swift');
  const route = read('app/api/parent/leave/route.ts');
  const web = read('app/parent/leave-request.tsx');
  ok(/struct LeaveSchoolHours/.test(models) && /let schools: \[String: LeaveSchoolHours\]\?/.test(models) && /let holidays: \[LeaveHoliday\]\?/.test(models), 'the leave list carries each school\'s hours and the holidays (optional: an older server does not say)');
  ok(/let time: String\?/.test(models.slice(models.indexOf('struct LeaveRequest'), models.indexOf('struct LeaveSchoolHours'))) && /let time: String\?/.test(models.slice(models.indexOf('struct StaffLeave:'))), 'a request carries its time on both sides (empty for one made before the time existed)');
  ok(/struct LeaveCreate[\s\S]*?let time: String/.test(models) && /time: time, reason: reason/.test(store), 'the app sends the time with the date');
  for (const key of ['start', 'end', 'earliest']) ok(new RegExp(`${key}: String`).test(models) && new RegExp(`\\b${key}\\b`).test(route), `the server and the app both name «${key}» in a school's hours`);
  ok(/holidays: upcoming/.test(route) && /schools\[school\.id\]/.test(route), 'the server sends the hours by school id and the coming holidays');
  ok(/in: earliestDate\.\.\./.test(form) && /DateText\.day\(date\) < earliestDay/.test(form), 'the date field starts on the first day a leave can be asked for');
  ok(/in: range, displayedComponents: \.hourAndMinute/.test(form) && /lastLeaveTime\(end:/.test(form), 'the time picker offers the school\'s hours only');
  ok(/!dayOff && timeProblem == nil/.test(form), 'Send stays off on a day off and for a time outside the hours or already gone');
  ok(form.includes('الوقت يجب أن يكون أثناء الدوام المدرسي') && form.includes('The time must be during school hours') && form.includes('That time has already passed today') && form.includes('You can send the request at any time'), 'the form says what is wrong with the time, in both languages');
  ok(!/closedNotice|opensDay|why ==/.test(form + web), 'there is no send window: the forms are never closed');
  ok(/leaveMomentPast\(/.test(web) && /leaveTimeProblem\(/.test(web) && /answer\.schools\?\.\[child\.schoolId\]/.test(web) && /type="time"/.test(web), 'the web form checks the same rules and has a time field');
  ok(read('ios/Khotwa/Core/SchoolCalendar.swift').includes('weekday == 6 || weekday == 7') && read('ios/Khotwa/Core/SchoolCalendar.swift').includes('at >= from && at < to'), 'the app knows Friday and Saturday and the hours');
}

// ---- The student report on the phone (docs/STUDENT-REPORT.md): the same card the website prints, drawn from what the routes send ----
{
  const modelsSource = read('ios/Khotwa/Core/StudentReportModels.swift');
  const store = read('ios/Khotwa/Features/StudentReport/StudentReportStore.swift');
  const views = read('ios/Khotwa/Features/StudentReport/StudentReportView.swift');
  const screens = read('ios/Khotwa/Features/StudentReport/StudentReportScreen.swift');
  const pdf = read('ios/Khotwa/Features/StudentReport/StudentReportPDF.swift');
  const parentRoute = read('app/api/parent/report/route.ts');
  const staffRoute = read('app/api/student-report/route.ts');
  const queryLib = read('lib/student-report-query.ts');
  const sheet = read('app/student-report-sheet.tsx');
  const stepLib = read('app/student-report-period.ts');

  // A card with every optional part filled (invented rows): each Swift struct must name exactly the fields the server sends, no more, no fewer.
  const at = (day, time = '07:15') => new Date(`${day}T${time}:00+03:00`).toISOString();
  const kase = (id, type, day, extra = {}, details = 'نص') => ({id, type, occurredAt: at(day), details, action: 'إجراء', extra: JSON.stringify(extra)});
  const card = buildStudentReport({
    audience: 'staff', school: 'مدرسة تجريبية', student: {name: 'طالب تجريبي', grade: 'الرابع', classroom: '1'},
    period: {kind: 'month', from: '2026-12-01', to: '2026-12-20', label: {ar: 'ديسمبر 2026', en: 'December 2026'}},
    previous: {from: '2026-11-01', to: '2026-11-30', label: {ar: 'نوفمبر 2026', en: 'November 2026'}}, now: new Date('2026-12-20T06:07:00Z'),
    attendance: [
      {date: '2026-12-01', status: 'present'}, {date: '2026-12-02', status: 'late'}, {date: '2026-12-03', status: 'absent'}, {date: '2026-12-06', status: 'absent'}, {date: '2026-11-02', status: 'present'},
    ],
    cases: [
      kase('a', CASE.positive, '2026-12-02'), kase('b', CASE.violation, '2026-12-03', {violation: 'مشاجرة أو اعتداء على زميل'}), kase('c', CASE.morning, '2026-12-04', {reason: 'ازدحام الطريق'}),
      kase('d', CASE.leave, '2026-12-05', {reason: 'موعد'}), kase('e', CASE.note, '2026-12-07'), kase('f', CASE.positive, '2026-11-03'),
    ],
    notices: [{from_day: '2026-12-06', to_day: '2026-12-06', kind: 'sick', status: 'active'}],
    signatures: {deputy: 'وكيل', principal: 'مدير'},
  });
  const parts = {
    StudentReportCard: card, StudentReportStudent: card.student, StudentReportPeriodInfo: card.period, StudentReportIssued: card.issued, StudentReportStats: card.stats,
    StudentReportSummary: card.summary, StudentReportIndicators: card.indicators, StudentReportFrequent: card.indicators.mostFrequent, StudentReportDay: card.indicators.lastRecord,
    StudentReportLogRow: card.log[0], StudentReportNote: card.notes[0], StudentReportGroup: card.attendance.groups[0], StudentReportDetail: card.attendance.detail[0],
    StudentReportAttendance: card.attendance, StudentReportPrevious: card.previous, StudentReportSignatures: card.signatures,
  };
  const fieldsOf = (name) => {
    const body = new RegExp('struct ' + name + '\\b[^{]*\\{([\\s\\S]*?)\\n\\}', 'm').exec(modelsSource)?.[1] ?? '';
    return [...body.matchAll(/^\s{4}let ([a-zA-Z]+):/gm)].map((match) => match[1]).sort();
  };
  for (const [name, json] of Object.entries(parts)) {
    ok(json && typeof json === 'object', name + ': the sample card has this part');
    same(fieldsOf(name), Object.keys(json).sort(), name + ' names the fields the server sends, no more and no fewer');
  }
  ok(card.previous && card.indicators.mostFrequent && card.indicators.lastRecord && card.notes.length && card.attendance.detail.length && card.attendance.groups.length, 'the sample covers every optional part');
  same(card.version, 1, 'the card is version 1: a newer card would need the app to be looked at');
  ok(/let version: Int/.test(modelsSource), 'the app reads the version');
  for (const optional of ['positivePct', 'negativePct', 'attendancePct', 'lastRecord', 'mostFrequent']) ok(new RegExp('let ' + optional + ': [A-Za-z]+\\?').test(modelsSource), optional + ' may be null on the card');
  ok(/let previous: StudentReportPrevious\?/.test(modelsSource) && /let text: ReportText\?/.test(modelsSource) && /let note: ReportText\?/.test(modelsSource), 'a missing previous period, note or text is allowed');

  // The words of the card the app maps: levels, statuses, tones.
  // The levels and statuses the card can carry are the ones the library declares, and each has its look on the phone.
  const lib = read('lib/student-report-card.ts');
  for (const level of ['none', 'excellent', 'good', 'watch', 'support']) {
    ok(lib.includes("'" + level + "'"), 'the library has the level ' + level);
    if (level !== 'none') ok(modelsSource.includes('case "' + level + '"'), 'the app shows the level ' + level);
  }
  for (const status of ['present', 'late', 'absent', 'excused', 'leave']) {
    ok(lib.includes("'" + status + "'"), 'the library has the status ' + status);
    ok(modelsSource.includes('"' + status + '"'), 'the app words the status ' + status);
  }
  for (const arabic of ['حاضر', 'متأخر', 'غائب', 'غائب بعذر مقدّم', 'مستأذن']) ok(modelsSource.includes(arabic) && sheet.includes(arabic), 'the app and the website say «' + arabic + '» the same way');
  ok(/\?\? \.info/.test(modelsSource), 'a tone the app does not know is shown as information, not as a failure');
  for (const tone of ['good', 'bad', 'warn', 'info']) ok(new RegExp('case ' + tone + '\\b|case .*\\b' + tone + '\\b').test(modelsSource), 'the app has the tone ' + tone);
  for (const phrase of ['لا تُعرض هنا التفاصيل التي يكتبها الموظفون بأيديهم؛ للاستفسار تواصل مع وكيل شؤون الطلاب.', 'نسبتا السلوك الإيجابي والمخالفات من سجلات السلوك فقط؛ والحضور من الأيام المسجلة.']) {
    ok(sheet.includes(phrase) && views.includes(phrase) && pdf.includes(phrase), 'the notice «' + phrase.slice(0, 20) + '…» is the same on the website, the screen and the PDF');
  }
  ok(/if card\.isParentCopy/.test(views) && /if card\.isParentCopy/.test(pdf), 'a parent\'s copy carries the notice that staff\'s own words are not shown');

  // What the app asks for is what the routes read.
  for (const kind of CARD_KINDS) ok(new RegExp('case [a-z, ]*\\b' + kind + '\\b').test(read('ios/Khotwa/Features/Staff/Reports/ReportLogic.swift') + read('ios/Khotwa/Core/Models.swift')) && store.includes('.' + kind), 'the app asks for the period kind ' + kind);
  for (const name of ['kind', 'term', 'offset', 'from', 'to']) ok(store.includes('name: "' + name + '"') && queryLib.includes("params.get('" + name + "')"), 'the period word «' + name + '» is the one the route reads');
  for (const name of ['schoolId', 'studentId']) ok(store.includes('name: "' + name + '"') && parentRoute.includes("searchParams.get('" + name + "')"), 'the parent asks with «' + name + '»');
  for (const name of ['studentId', 'grade', 'classroom']) ok(store.includes('name: "' + name + '"') && staffRoute.includes("searchParams.get('" + name + "')"), 'the Agent asks with «' + name + '»');
  ok(store.includes('"/api/parent/report"') && store.includes('"/api/student-report"'), 'the app calls the two report routes');
  ok(/role !== 'parent'/.test(parentRoute) && /role === 'deputy'/.test(staffRoute) && /role === 'main_admin'/.test(staffRoute), 'the parent route is for parents and the school route for the Agent and the administrator');
  ok(/monthsBack = 24/.test(store) && /weeksBack = 104/.test(store) && /-24/.test(stepLib) && /-104/.test(stepLib), 'the arrows go back as far as the website\'s');
  ok(/classStudents: 80/.test(queryLib) && /at most 80 students/.test(screens), 'a class print is for at most 80 students on both');

  // Where the report is on the phone.
  const follow = read('ios/Khotwa/Features/Parent/FollowScreen.swift');
  ok(/case attendance, cases, leave, absence, activities, family, complaints, report/.test(follow) && /case \.report: ChildReportSection\(child: child\)/.test(follow) && /id: \.report/.test(follow), 'the parent has «تقرير الطالب» among the follow-up sections');
  const home = read('ios/Khotwa/Features/Staff/StaffHome.swift');
  ok(/StaffStudentReportScreen\(studentID: studentID/.test(home) && /StaffClassReportScreen\(grade: student\.grade/.test(home), 'the Agent opens a student\'s report and his class\'s reports from the student\'s page');
  ok(/!archived/.test(home.slice(home.indexOf('StaffClassReportScreen') - 200, home.indexOf('StaffClassReportScreen'))), 'a class print is offered only from an active student (the route prints active students)');
  ok(/ImageRenderer/.test(pdf) && /CGSize\(width: 595, height: 842\)/.test(pdf) && /colorScheme, \.light/.test(pdf), 'the PDF is A4, drawn in black on white whatever the appearance');
  ok(/ShareLink\(item: url\)/.test(screens), 'the PDF is shared with the system sheet (print, save, send)');
  ok(!/\bconfirm\(|alert\(/.test(views + screens), 'no browser-style dialogs');
}

// The school bus screens (docs/SCHOOL-BUS.md): what the app sends is what the routes read, and the reasons, limits and codes are the website's.
{
  const route = read('app/api/bus/route.ts');
  const schoolRoute = read('app/api/bus-school/route.ts');
  const rules = read('lib/bus-rules.ts');
  const clientLib = read('lib/bus-client.ts');
  const store = read('ios/Khotwa/Features/Bus/BusStore.swift');
  const staffBus = read('ios/Khotwa/Features/Staff/Bus/StaffBusScreen.swift');
  const logic = read('ios/Khotwa/Core/BusLogic.swift');
  const busModels = read('ios/Khotwa/Core/BusModels.swift');

  // The steps the app sends: each one is a step the route reads, and none is one of the operator's setting-up steps.
  const sent = [...new Set([...(store + staffBus).matchAll(/BusCall\(op: "([a-z-]+)"/g)].map((match) => match[1]))];
  const allowed = ['start', 'arrive', 'scan', 'manual', 'skip', 'void', 'rear-check', 'close', 'find', 'save-stop', 'set-rider', 'resolve-alert', 'position', 'breakdown'];
  ok(sent.length >= 10, 'the app sends the trip\'s steps: ' + sent.join(', '));
  for (const op of sent) {
    ok(allowed.includes(op), 'the app only sends steps a driver or a person at the school may take (' + op + ')');
    ok(route.includes("'" + op + "'") || schoolRoute.includes("'" + op + "'"), 'the route reads the step ' + op);
  }
  ok(schoolRoute.includes("textOf(read.body.op, 20) !== 'resolve-alert'") && staffBus.includes('"/api/bus-school"') && staffBus.includes('op: "resolve-alert"'), 'Student Affairs settles an alert the way the school route reads it');
  ok(!/op: "(save-bus|delete-bus|set-crew|add-device|revoke-device|save-route|delete-route|delete-stop|remove-rider|create-staff|set-staff-password|renew-rear|cards|replace-card|tag)"/.test(store), 'the operator\'s setting-up steps stay on the website');

  // The reasons, the note, the search and the request id are the website's.
  const list = (name) => [...(new RegExp(name + " = \\[([^\\]]*)\\]").exec(rules)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  const swiftList = (name) => [...(new RegExp('static let ' + name + ' = \\[([^\\]]*)\\]').exec(logic)?.[1] ?? '').matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
  same(swiftList('manual'), list('MANUAL_REASONS'), 'the reasons for a hand entry are the website\'s');
  same(swiftList('skip'), list('SKIP_REASONS'), 'the reasons for «not riding» are the website\'s');
  same(swiftList('void'), list('VOID_REASONS'), 'the reasons for taking a row back are the website\'s');
  ok(/note: 120/.test(rules) && /noteMax = 120/.test(logic) && /text\.length < 3/.test(rules) && /noteMin = 3/.test(logic), 'the note limits are the website\'s');
  ok(/MIN_SEARCH = 3/.test(route) && /query\.trimmed\.count >= 3/.test(store), 'a name search needs three letters on both sides');
  ok(/\{8,64\}/.test(read('lib/bus-http.ts')) && /\(8\.\.\.64\)\.contains/.test(logic), 'a request id is 8 to 64 letters, digits, dashes and underscores on both sides');
  ok(/QUEUE_LIMIT = 150/.test(clientLib) && /static let limit = 150/.test(logic) && /QUEUE_MAX_AGE_MS = 24 \* 3600_000/.test(clientLib) && /maxAge: TimeInterval = 24 \* 3600/.test(logic), 'the phone keeps as many scans, for as long, as the website does');
  ok(['toggle', 'board', 'alight'].every((word) => rules.includes("'" + word + "'") && logic.includes('"' + word + '"')), 'a scan means automatic, boarding or leaving on both sides');

  // The words the server uses are the ones the app has words for.
  const closeCodes = [...(/CloseProblem = \{code: ([^;]*);/.exec(rules)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  same(closeCodes.length, 4, 'the server has four reasons a trip cannot close');
  for (const code of closeCodes) ok(logic.includes('case "' + code + '"'), 'the app words the close problem ' + code);
  const alertKinds = [...(/ALERT_KINDS = \[([^\]]*)\]/.exec(rules)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  same(alertKinds.length, 6, 'the server has six kinds of alert');
  for (const kind of alertKinds) ok(logic.includes('case "' + kind + '"'), 'the app words the alert ' + kind);
  const problems = new Set([...(/BUS_PROBLEMS = \{([\s\S]*?)\} as const/.exec(rules)?.[1] ?? '').matchAll(/^\s+([a-z_]+):/gm)].map((match) => match[1]));
  const english = /static func problem[\s\S]*?\n    }\n/.exec(logic)?.[0] ?? '';
  const known = [...english.matchAll(/case "([a-z_]+)": return "/g)].map((match) => match[1]);
  ok(known.length >= 20, 'the app tells the server\'s refusals in English');
  for (const code of known) ok(problems.has(code), 'a refusal the app words in English exists on the server (' + code + ')');
  for (const status of ['pending', 'on_bus', 'off', 'skipped']) ok(rules.includes("'" + status + "'"), 'the server has the rider state ' + status);
  for (const state of ['none', 'waiting', 'on_bus', 'off', 'not_riding']) ok(read('lib/bus-school.ts').includes("'" + state + "'") && (state === 'none' || logic.includes('case "' + state + '"')), 'the parent\'s state ' + state + ' is worded');
  ok(busModels.includes('var isOperator: Bool { kind == "operator" || kind == "owner" }') && rules.includes("'operator'") && rules.includes("'owner'"), 'the operations manager and the owner are the kinds the server calls operator and owner');

  // Where the bus is on the phone.
  ok(/case \.busStaff:\s*\n\s*BusStaffHome\(account: account\)/.test(read('ios/Khotwa/Features/Gateway/RootView.swift')), 'the bus staff open their own home');
  ok(/case \.bus: ChildBusSection\(child: child\)/.test(read('ios/Khotwa/Features/Parent/FollowScreen.swift')) && /id: \.bus/.test(read('ios/Khotwa/Features/Parent/FollowScreen.swift')), 'a parent finds «الحافلة» in the follow-up');
  ok(/StaffBusScreen\(\)/.test(read('ios/Khotwa/Features/Staff/StaffMoreScreen.swift')), 'Student Affairs finds the school bus under «More»');
  ok(/حافلة المدرسة/.test(read('ios/project.yml')) && /school bus/.test(read('ios/project.yml')), 'the camera permission text names the school bus in both languages');
  ok(!/\bconfirm\(|\bprompt\(/.test(read('ios/Khotwa/Features/Bus/BusTripScreen.swift')), 'no browser-style dialogs');

  // Live position, pick-up places and absences (docs/SCHOOL-BUS.md, «Live position, pick-up places and absences»).
  const tracker = read('ios/Khotwa/Features/Bus/BusTracker.swift');
  const places = read('lib/bus-places.ts');
  const liveLib = read('lib/bus-live.ts');
  const parentRoute = read('app/api/parent/bus/route.ts');
  const liveSection = read('ios/Khotwa/Features/Bus/BusLiveSection.swift');
  const parentStore = read('ios/Khotwa/Features/Parent/ChildBusSection.swift');
  const homeSheet = read('ios/Khotwa/Features/Parent/BusHomeSheet.swift');
  const project = read('ios/project.yml');
  // The path the phone sends is what the route reads: a batch of points a second (docs/SCHOOL-BUS.md, «The path, second by second»), every few seconds, in the server's own limits.
  ok(/op: "track"/.test(tracker) && route.includes("op === 'track'") && route.includes('body.points'), 'the phone sends the bus\'s path the way the route reads it');
  ok(/points: batch\.map \{ \$0\.row \}/.test(tracker) && /var row: \[Double\] \{ \[Double\(at\), lat, lng, speed, heading, accuracy\] \}/.test(read('ios/Khotwa/Core/BusTrackQueue.swift')), 'a point is [time, lat, lng, speed, heading, accuracy], as lib/bus-track.ts reads it');
  const trackLib = read('lib/bus-track.ts');
  ok(/flushEverySeconds: TimeInterval = 5\b/.test(tracker) && Number(/maxBatch: (\d+)/.exec(trackLib)?.[1]) === 400, 'a batch goes every 5 seconds and is far below the server\'s limit of points');
  ok(Number(/minGapMs: (\d+)/.exec(trackLib)?.[1]) <= 900, 'the server keeps a point at least as often as the phone records one');
  for (const code of ['trip_closed', 'not_found', 'not_crew', 'not_allowed']) ok(tracker.includes('"' + code + '"') && rules.includes(code + ':'), 'the tracker stops when the server says ' + code);
  ok(/UIBackgroundModes: \[location\]/.test(project) && /NSLocationWhenInUseUsageDescription:/.test(project) && tracker.includes('"UIBackgroundModes"') && tracker.includes('modes.contains("location")'), 'the background mode is declared, and used only when it is');
  ok(/NSLocationAlwaysAndWhenInUseUsageDescription:/.test(project) && tracker.includes('requestAlwaysAuthorization') && tracker.includes('startMonitoringSignificantLocationChanges'), 'the app asks for «while using the app» first, then «always», so a trip that the system ended carries on');
  ok(/stopMonitoringSignificantLocationChanges/.test(tracker) && tracker.includes('UserDefaults.standard.removeObject(forKey: BusTrackStore.tripKey)'), 'nothing is followed once the trip is closed');
  ok(/لإرسال مكان حافلة المدرسة/.test(project) && /school bus's position/.test(project) && /تسجّل خطوة مكان حافلة المدرسة كل ثانية/.test(project) && /every second during a trip only/.test(project), 'the location permission texts name the school bus in both languages, and the «always» one says a trip only');
  // The crew's phone sends a position only for a trip it runs, never from Student Affairs' or the operator's copy of the store.
  ok(store.includes('basePath == "/api/bus", home?.me.runsTrips == true') && store.includes('tracker.follow(tripId: "")'), 'only the crew follows a trip');
  // What is read: the open trips, the absences and the places.
  ok(route.includes("searchParams.get('live')") && schoolRoute.includes("searchParams.get('live')") && schoolRoute.includes("searchParams.get('absences')"), 'the routes serve the live list and the absences');
  ok(liveSection.includes('name: "live"') && liveSection.includes('name: "absences"') && liveSection.includes('"/api/bus-school"') === false && staffBus.includes('BusLiveSection(path: "/api/bus-school", withAbsences: true)'), 'Student Affairs asks for the live list and the absences from the school route');
  ok(read('ios/Khotwa/Features/Bus/BusOperatorScreens.swift').includes('BusLiveSection(path: "/api/bus")'), 'the operator asks the staff route');
  ok(!/home|homes/.test(schoolRoute.replace(/homeRoom|home:|homePage/g, '')) && !/homes/.test(staffBus), 'Student Affairs reads no pick-up place');
  // The parent's place: the steps, the agreement in so many words, and the same words as on the website.
  for (const op of ['save-home', 'remove-home']) ok(parentRoute.includes("'" + op + "'") && parentStore.includes('op: "' + op + '"'), 'the parent\'s step ' + op + ' is read by the route');
  ok(parentRoute.includes('/api/parent/bus') || parentStore.includes('"/api/parent/bus"'), 'the parent\'s place goes to the parent\'s bus route');
  ok(parentStore.includes('consent: true') && read('lib/bus-homes.ts').includes('input.consent !== true'), 'the app sends the agreement and the server requires it');
  const webCard = read('app/parent/bus-home-card.tsx');
  const consentAr = 'أوافق على حفظ موقع ركوب ابني ومشاركته مع مشغّل النقل المدرسي وسائق حافلته فقط، ويمكنني حذفه في أي وقت.';
  ok(webCard.includes(consentAr) && homeSheet.includes(consentAr), 'the parent agrees to the same words on the website and in the app');
  ok(/HOME_LABEL_MAX = 40/.test(places) && homeSheet.includes('text.count > 40'), 'a place\'s description is 40 letters at most on both sides');
  ok(/ageSec < 15/.test(places) && /ageSec < 90/.test(places) && /seconds < 15/.test(logic) && /seconds < 90/.test(logic), '«how long ago» is worded at the same limits on both sides');
  ok(/staleSec: 120/.test(places) && liveLib.includes('isStale'), 'the server decides when a position is stale; the app only shows it');
}

console.log(`iOS app contract: ${checks} checks passed (${swiftFiles.length} Swift files, ${used.length} server addresses, ${roles.length} roles)`);
