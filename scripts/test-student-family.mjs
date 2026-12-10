// Family suggestions and confirmed sibling links (lib/student-family.ts). These two checks lived in test-day-summary until the day-close
// code was removed (C11 of docs/DUPLICATES-AUDIT.md); they are kept here.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import ts from 'typescript';
const cache={};function load(file){if(cache[file])return cache[file];const exports={};cache[file]=exports;new Function('exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports,name=>load(path.join(path.dirname(file),name)+'.ts'));return exports;}
const {familyFor,siblingSuggestions}=load('lib/student-family.ts');
const student={id:'s',name:'طالب',phone:'0500000000',active:1,grade:'رابع',classroom:'أ'};
const students=[student,{...student,id:'brother',phone:'+966 50 000 0000'},{...student,id:'other',phone:'0501111111'},{...student,id:'archived',active:0}],members=[{studentId:'s',familyId:'f'},{studentId:'other',familyId:'f'},{studentId:'archived',familyId:'f'}];
assert.deepEqual(familyFor('s',students,members).map(s=>s.id),['other']);
assert.deepEqual(siblingSuggestions('s',students,members).map(s=>s.id),['brother']);
console.log('Student family passed: confirmed links (archived students left out) and suggestions by the same mobile number.');
