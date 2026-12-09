import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('typescript'),react=require('react');let fieldId=0;const localeContext={ui:text=>text,language:'ar'};
function load(file){file=path.resolve(file);const exports={};new Function('require','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(name=>name==='react'?{...react,useId:()=>':field-'+(++fieldId)+':',useContext:()=>localeContext}:name.startsWith('.')?load(path.resolve(path.dirname(file),name)+(fs.existsSync(path.resolve(path.dirname(file),name)+'.ts')?'.ts':'.tsx')):require(name),exports);return exports;}
const Choice=load('app/quick-choice-field.tsx').default,fields=load('lib/case-fields.ts');
function walk(node,out=[]){if(!node||typeof node!=='object')return out;if(Array.isArray(node)){for(const x of node)walk(x,out);return out;}out.push(node);walk(node.props?.children,out);return out;}
for(const choices of [fields.LEAVE_REASONS,fields.RELATIONSHIPS,fields.VIOLATIONS,fields.BEHAVIOR_ACTIONS]){
 let changed=[];const tree=Choice({label:'اختيار',value:'',choices,required:true,onChange:v=>changed.push(v)}),nodes=walk(tree),selects=nodes.filter(n=>n.type==='select'),options=nodes.filter(n=>n.type==='option');
 assert.equal(changed.length,0,'render never selects a value or saves a record');assert.equal(selects.length,1,'one drop-down per question');
 assert.equal(options.length,choices.length+1,'all existing choices retained, plus the empty first row');assert.equal(options[0].props.value,'','the first row is empty: nothing is chosen until the person chooses');
 assert.ok(selects[0].props.required&&selects[0].props.value==='','a required question starts unanswered so the form refuses to save without it');
 assert.deepEqual(options.slice(1).map(n=>n.props.value),choices,'the rows are the existing choices in order');
 selects[0].props.onChange({target:{value:choices[0]}});assert.deepEqual(changed,[choices[0]],'one selection calls the existing field handler once');
 const rare=Choice({label:'اختيار',value:choices.at(-1),choices,required:true,onChange:()=>{}}),picked=walk(rare).filter(n=>n.type==='select');assert.equal(picked[0].props.value,choices.at(-1),'a rare choice is shown as the chosen row');
 const stored=Choice({label:'اختيار',value:'قيمة قديمة محفوظة',choices,required:true,onChange:()=>{}}),kept=walk(stored).filter(n=>n.type==='option').map(n=>n.props.value);assert.ok(kept.includes('قيمة قديمة محفوظة'),'a stored value that is no longer a choice is kept, not lost');
 let blocked=false;const disabled=walk(Choice({label:'اختيار',value:'',choices,disabled:true,onChange:()=>blocked=true})).filter(n=>n.type==='select');disabled[0].props.onChange({target:{value:choices[0]}});assert.equal(blocked,false,'a disabled drop-down cannot change state');assert.equal(disabled[0].props.disabled,true);
}
assert.equal(fields.caseExtraError(fields.CASE_TYPES[1],{exitTime:'10:00',recipientName:'مستلم تجريبي',reason:'أخرى',relationship:'الأب'}),'وضّح السبب الآخر','custom reason still required');
assert.equal(fields.caseExtraError(fields.CASE_TYPES[1],{exitTime:'10:00',recipientName:'مستلم تجريبي',reason:'موعد',relationship:'أخرى'}),'وضّح صلة القرابة','custom relationship still required');
console.log('Quick choices passed: no automatic selection/save, all choices retained as drop-down rows, controlled updates, native required selects, stored values kept, disabled guard and existing case validation.');
