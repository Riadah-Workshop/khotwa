// "Send to the app" in a case's notice dialog: the case type decides the notice category and title (an early leave is an "exit" notice),
// the notice goes through the same server door as the notices screen (so the parent's phone gets a push), and the case is marked as told.
import fs from 'node:fs';
import ts from 'typescript';
import {assertions} from './support/checks.mjs';

let checks = 0;
const {ok, eq, deep} = assertions(() => { checks++; });
const read = (file) => fs.readFileSync(file, 'utf8');
const load = (file) => { const out = {}; new Function('exports', ts.transpileModule(read(file), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText)(out); return out; };
const {caseNotice, caseNoticeProblem, NOTICE_CATEGORY_BY_CASE_TYPE, NOTICE_TITLE_BY_CATEGORY, NOTICE_BODY_MAX} = load('lib/case-notice.ts');

// Every case type has a category, and every category is one the server accepts for a notice about a student.
const caseTypes = [...(/export const CASE_TYPES=\[(.*?)\] as const;/s.exec(read('lib/case-fields.ts'))?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
const categories = [...(/export const STUDENT_CATEGORIES = \[(.*?)\] as const;/s.exec(read('lib/notifications.ts'))?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
eq(caseTypes.length, 9, 'nine case types are read from the server list');
for (const type of caseTypes) {
  ok(NOTICE_CATEGORY_BY_CASE_TYPE[type], `"${type}" has a notice category`);
  ok(categories.includes(NOTICE_CATEGORY_BY_CASE_TYPE[type]), `"${type}" -> "${NOTICE_CATEGORY_BY_CASE_TYPE[type]}" is a category the server accepts`);
}
eq(Object.keys(NOTICE_CATEGORY_BY_CASE_TYPE).length, caseTypes.length, 'no extra, unknown case type in the table');
eq(NOTICE_CATEGORY_BY_CASE_TYPE['الاستئذان'], 'exit', 'an early leave is an exit notice');

// Titles: one per category used, the same words as the app and the notices screen, within the server's limits.
const swiftTitles = Object.fromEntries([...(/private static let titles[^=]*=\s*\[(.*?)\n    \]/s.exec(read('ios/Khotwa/Features/Staff/NoticeKinds.swift'))?.[1] || '').matchAll(/"(\w+)": \("([^"]+)"/g)].map((m) => [m[1], m[2]]));
for (const category of new Set(Object.values(NOTICE_CATEGORY_BY_CASE_TYPE))) {
  const title = NOTICE_TITLE_BY_CATEGORY[category];
  ok(title && title.length >= 3 && title.length <= 120, `category "${category}" has a title of the allowed length`);
  eq(title, swiftTitles[category], `the title of "${category}" is the app's own`);
}

// The notice itself.
const early = caseNotice('الاستئذان', '  تم استئذان الطالب وخروجه الساعة 10:30.  ');
deep(early, {category: 'exit', title: 'إشعار استئذان وخروج', body: 'تم استئذان الطالب وخروجه الساعة 10:30.'}, 'an early-leave message becomes an exit notice, trimmed');
eq(caseNotice('نوع غير معروف', 'نص').category, 'general', 'an unknown type is a general notice');
eq(caseNotice('الاستئذان', 'ا'.repeat(NOTICE_BODY_MAX + 500)).body.length, NOTICE_BODY_MAX, 'the text stays within what the server takes');
ok(NOTICE_BODY_MAX === Number(/body: \{min: 3, max: (\d+)\}/.exec(read('lib/notifications.ts'))?.[1]), 'the limit is the server\'s');

// What to tell the agent when nobody was reached.
eq(caseNoticeProblem({sent: 1}), null, 'sent: no problem');
eq(caseNoticeProblem({sent: 0, skipped: [{reason: 'duplicate'}]}), 'duplicate', 'the same notice moments ago');
eq(caseNoticeProblem({sent: 0, skipped: [{reason: 'no_phone'}]}), 'no_phone', 'no valid number');
eq(caseNoticeProblem({sent: 0, skipped: [{reason: 'inactive'}]}), 'inactive', 'inactive student');
eq(caseNoticeProblem({sent: 0, skipped: []}), 'other', 'nothing sent for another reason');

// The screen: one button that posts to the notices door, then marks the case as told; blocked for read-only accounts.
const dashboard = read('app/dashboard.tsx');
ok(dashboard.includes("import {caseNotice,caseNoticeProblem} from '../lib/case-notice';"), 'the dashboard uses the helper');
ok(/async function sendToApp\(\)\{if\(!contactEdit\|\|appSending\|\|readOnly\)return;/.test(dashboard), 'a read-only account cannot send');
ok(dashboard.includes("op:'send-student',data:{studentIds:[contactEdit.c.studentId],category:notice.category,priority:'normal',title:notice.title,body:notice.body}"), 'it posts one student, with the category, title and text');
ok(dashboard.includes("mutate('contact',{caseId:contactEdit.c.id,status:'sent',message:contactEdit.message})") && /answer\.withoutAccount/.test(dashboard), 'the case is marked as told, and a parent without the app is said so');
ok(/onClick=\{sendToApp\}/.test(dashboard) && /disabled=\{busy\|\|appSending\|\|readOnly\|\|!contactEdit\.message\.trim\(\)\}/.test(dashboard), 'the button is there and is off while sending or empty');

// The server side it relies on: only Student Affairs sends, the category must be a student category, and the parent's phones are pushed.
const inbox = read('app/api/inbox/route.ts');
ok(/case 'send-student':\s*return await sendToParents\(/.test(inbox) && /async function sendToParents\(me: Me, data: Record<string, unknown>\) \{\s*if \(!isStaff\(me\)\)/.test(inbox), 'only staff reach send-student');
ok(/await sendPush\(env, phones, noticePush\(\)\);/.test(inbox), 'the parents\' phones are pushed after the notices are saved');
ok(read('lib/push.ts').includes("title: 'إشعار من المدرسة'"), 'the lock screen says only that a notice is waiting');

console.log(`Case notice passed: ${checks} checks.`);
