#!/usr/bin/env node
// «Find a student» starts empty: grade, then class, then the students; a typed word also lists matches (lib/student-finder.ts).
import assert from 'node:assert/strict';
import {assertions} from './support/checks.mjs';
import fs from 'node:fs';
import {ALL_CLASSES, cleanPick, findStudents, finderClasses, finderGrades} from '../lib/student-finder.ts';

let checks = 0;
const {ok, deep: eq} = assertions(() => { checks++; });

const row = (id, name, grade, classroom, extra = {}) => ({id, name, grade, classroom, guardian: 'ولي ' + name, phone: '0501234' + id.padStart(3, '0'), active: true, ...extra});
const students = [
  row('1', 'سالم أحمد', 'الصف الثاني المتوسط', 'ب'),
  row('2', 'خالد عمر', 'الصف الأول المتوسط', 'أ'),
  row('3', 'فهد علي', 'الصف الأول المتوسط', 'ب'),
  row('4', 'ياسر محمد', 'الصف الأول المتوسط', 'أ'),
  row('5', 'ماجد صالح', 'الصف الثالث المتوسط', '1', {active: false}),
  row('6', 'تركي بدر', 'الصف الأول المتوسط ', 'أ'),
];
const pick = (grade = '', classroom = '', query = '', showArchived = false) => ({grade, classroom, query, showArchived});

// --- nothing is shown at the start --------------------------------------------------------------------------------------
{
  const start = findStudents(students, pick());
  ok(!start.ready && start.list.length === 0 && start.next === 'grade', 'at the start no student is listed and the grade is asked for');
  const gradeOnly = findStudents(students, pick('الصف الأول المتوسط'));
  ok(!gradeOnly.ready && gradeOnly.list.length === 0 && gradeOnly.next === 'classroom', 'a grade alone lists nobody; the class is asked for next');
  const blank = findStudents(students, pick('', '', '   '));
  ok(!blank.ready, 'spaces in the search box do not list everybody');
  const classOnly = findStudents(students, pick('', 'أ'));
  ok(!classOnly.ready, 'a class without a grade lists nobody');
}

// --- grade then class ------------------------------------------------------------------------------------------------------
{
  const one = findStudents(students, pick('الصف الأول المتوسط', 'أ'));
  ok(one.ready && one.next === 'none', 'grade and class: the list is shown');
  eq(one.list.map(s => s.id).sort(), ['2', '4', '6'], 'only that class, with the same grade written with a trailing space');
  const all = findStudents(students, pick('الصف الأول المتوسط', ALL_CLASSES));
  eq(all.list.map(s => s.id).sort(), ['2', '3', '4', '6'], '«all classes» lists the whole grade');
  eq(all.list.map(s => s.classroom.trim()), ['أ', 'أ', 'أ', 'ب'], 'sorted by class');
  ok(!findStudents(students, pick('الصف الثالث المتوسط', ALL_CLASSES)).list.length, 'an archived student is hidden');
  eq(findStudents(students, pick('الصف الثالث المتوسط', ALL_CLASSES, '', true)).list.map(s => s.id), ['5'], '…and shown when archived students are on');
}

// --- typing ----------------------------------------------------------------------------------------------------------------------
{
  eq(findStudents(students, pick('', '', 'فهد')).list.map(s => s.id), ['3'], 'a typed name lists its matches without picking a grade');
  eq(findStudents(students, pick('', '', 'الاول')).list.length, 4, 'alef forms do not matter (الأول / الاول)');
  eq(findStudents(students, pick('', '', '٠٥٠١٢٣٤٠٠٢')).list.map(s => s.id), ['2'], 'Arabic digits find a phone');
  eq(findStudents(students, pick('الصف الأول المتوسط', '', 'سالم')).list.length, 0, 'a grade picked without a class still narrows a typed word');
  eq(findStudents(students, pick('الصف الأول المتوسط', 'أ', 'خالد')).list.map(s => s.id), ['2'], 'typing narrows the picked class');
  ok(findStudents(students, pick('', '', 'zzz')).ready, 'no match is still a result (an empty list), not the start hint');
  eq(findStudents(students, pick('', '', 'zzz')).list, [], 'no match: empty list');
}

// --- the choices ------------------------------------------------------------------------------------------------------------------
{
  eq(finderGrades(students, false), ['الصف الأول المتوسط', 'الصف الثاني المتوسط'], 'each grade once, school order, no archived-only grade');
  eq(finderGrades(students, true), ['الصف الأول المتوسط', 'الصف الثاني المتوسط', 'الصف الثالث المتوسط'], 'archived grades appear when asked');
  eq(finderClasses(students, 'الصف الأول المتوسط', false), ['أ', 'ب'], 'classes of one grade, each once');
  eq(finderClasses(students, '', false), [], 'no grade, no classes');
  eq(finderClasses(students, 'غير موجود', false), [], 'unknown grade, no classes');
  const ten = [row('7', 'أ', 'الصف العاشر', '10'), row('8', 'ب', 'الصف العاشر', '2'), row('9', 'ج', 'الصف الثاني', '1'), row('10', 'د', 'الصف الحادي عشر', '1')];
  eq(finderGrades(ten, false), ['الصف الثاني', 'الصف العاشر', 'الصف الحادي عشر'], 'grades are in school order, not alphabetical');
  eq(finderClasses(ten, 'الصف العاشر', false), ['2', '10'], 'class numbers sort as numbers');
}

// --- a pick that went away ---------------------------------------------------------------------------------------------------------
{
  eq(cleanPick(students, pick('الصف الخامس', 'أ')), pick('', ''), 'a grade that is gone counts as no pick');
  eq(cleanPick(students, pick('الصف الأول المتوسط', 'ز')).classroom, '', 'a class that is gone counts as no class');
  eq(cleanPick(students, pick('الصف الأول المتوسط', ALL_CLASSES)).classroom, ALL_CLASSES, '«all classes» stays');
  ok(!findStudents(students, pick('الصف الخامس', 'أ')).ready, 'a stale pick shows the start hint, not everybody');
  ok(!findStudents([], pick()).ready, 'no students at all: nothing to list');
}

// --- the screen --------------------------------------------------------------------------------------------------------------------
{
  const dash = fs.readFileSync('app/dashboard.tsx', 'utf8');
  const section = dash.slice(dash.indexOf("{(tab==='search'||tab==='students')"), dash.indexOf("{tab==='class-late'&&<section"));
  ok(/finder-pick/.test(section) && (section.match(/<ChoiceMenu /g) || []).length === 2, 'two pickers: grade and class');
  ok(/disabled=\{!finderPick\.grade\}/.test(section), 'the class picker waits for a grade');
  ok(/\{!finder\.ready&&students\.length>0&&<div className="finder-hint" role="status">/.test(section), 'the hint is shown (and announced) until something is picked, on the search page and in the directory');
  ok(/rows=finder\.list,/.test(dash) && !/\bfound=students\.filter/.test(dash), 'both pages list the finder rows; the directory no longer lists everyone');
  ok(/\{students\.length>0&&<div className="finder-pick"/.test(section), 'the pickers are on both pages');
  ok(/\{tab==='students'&&<label className="finder-archived"><input type="checkbox" checked=\{showArchived\}/.test(section), 'the directory offers «show archived» before anything is listed, to restore an archived student');
  ok(/\{rows\.length\?<div className="table-wrap">/.test(section) && /rows\.map\(s=>/.test(section), 'one table for both pages');
  ok(/setFindGrade\(g\);setFindClass\(''\)/.test(section), 'changing the grade clears the class');
  ok(/\(finder\.ready\|\|!students\.length\)&&<>/.test(section) && !/tab==='students'\|\|finder\.ready/.test(section), 'the table waits for the finder on both pages, and an empty school still offers «add a student»');
  ok(/empty\(query\|\|students\.length>0\?'لا توجد نتائج':'أضف أول طالب'/.test(section), 'nothing found says so; a school with no students says «add a student»');
  for (const button of ['إضافة طالب', 'استيراد وتصدير', 'بطاقات ملفات الطلاب', 'تحديث قوائم حصر اليوم']) ok(section.includes(button), `the directory keeps «${button}»`);
  ok(/hidden:tab!=='students'/.test(section), 'edit and archive stay on the directory only');
  const css = fs.readFileSync('app/ui/student-finder.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/\.finder-archived\{[^}]*min-block-size:44px/.test(css), 'the archived checkbox is a 44px target');
  ok(!/!important/.test(css) && /min-block-size:44px/.test(css), 'finder styles: no !important, 44px buttons');
  const dict = fs.readFileSync('lib/ui-translations.ts', 'utf8');
  for (const word of ['اختر الصف', 'اختر الفصل', 'كل فصول الصف', 'مسح الاختيار', 'اختر الفصل الآن', 'ابدأ باختيار الصف']) ok(dict.includes(`'${word}'`), `no English for: ${word}`);
}

console.log(`ok: student finder (${checks} checks)`);
