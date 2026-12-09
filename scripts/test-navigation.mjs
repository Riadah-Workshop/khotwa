import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source=ts.createSourceFile('dashboard.tsx',fs.readFileSync('app/dashboard.tsx','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const dashboard=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='Dashboard');
const names=['canLeaveAttendance','go','newCase','startCase'];
const functions=dashboard.body.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text)).map(n=>n.getText(source)).join('\n');
const effect=dashboard.body.statements.find(n=>ts.isExpressionStatement(n)&&n.getText(source).includes("window.addEventListener('hashchange'"));
const alias=source.statements.find(n=>ts.isVariableStatement(n)&&n.getText(source).startsWith('const pageFromHash'));
assert.ok(alias,'the helper that sends the removed day pages to the assistant exists');
const code=ts.transpile(alias.getText(source)+'\n'+functions+'\n'+effect.getText(source),{target:ts.ScriptTarget.ES2022});
const harness=new Function('assert',`let busy=false,tab='attendance',profile=null,query='بحث',error='خطأ',caseForm={type:'التأخر الصباحي'},caseEditing=null,viewCase=null,attendanceDirty={current:true},allowed=false,prompts=0,asked=[],listener;
const INCIDENT_TYPE='الوقائع والإسعافات';const ui=text=>text;
const TYPES=['التأخر الصباحي','الاستئذان','','','','التواصل مع ولي الأمر'],caseDraft={hasWork:false,clear:()=>{}},setClassLateGroup=()=>{},datetimeLocal=()=> '2026-10-15T08:30';
const CLASS_LATE_TYPE='التأخر عن دخول الحصة',blankClassLate=()=>({type:CLASS_LATE_TYPE});
const NAV=[['home'],['attendance'],['case'],['desk']],location={hash:'#attendance'},history={replaceState:(a,b,hash)=>{location.hash=hash;}},window={addEventListener:(name,fn)=>listener=fn,removeEventListener:()=>{}},ask=request=>{prompts++;asked.push(request.message);if(allowed)request.run();},useEffect=fn=>fn(),setDeskTarget=()=>{},setTab=x=>tab=x,setProfile=x=>profile=x,setQuery=x=>query=x,setError=x=>error=x,setCaseEditing=x=>caseEditing=x,setViewCase=x=>viewCase=x,setCaseForm=x=>caseForm=x,blankCase=()=>({studentId:''});
${code}
go('home');assert.equal(tab,'attendance');assert.equal(location.hash,'#attendance');assert.equal(attendanceDirty.current,true);
newCase('student');assert.equal(caseForm.type,'التأخر الصباحي');
location.hash='#home';listener();assert.equal(tab,'attendance');assert.equal(location.hash,'#attendance');
allowed=true;go('home');assert.equal(tab,'home');assert.equal(location.hash,'home');assert.equal(attendanceDirty.current,false);assert.equal(query,'');
const before=prompts;go('attendance');assert.equal(prompts,before);assert.ok(asked.length>=3&&asked.every(m=>m.includes('حصر')),'leaving unsaved attendance is asked about in the page, with the same question');
newCase('student');assert.equal(tab,'case');assert.equal(location.hash,'case');assert.equal(caseForm.studentId,'student');
location.hash='#home';listener();assert.equal(tab,'home');
// The two removed pages: an old link or bookmark to either one opens the assistant instead of nothing.
for(const old of ['#day-start','#day-end']){tab='home';attendanceDirty.current=false;location.hash=old;listener();assert.equal(tab,'desk');}
tab='home';
busy=true;go('attendance');assert.equal(tab,'home');
`);
harness(assert);console.log('Navigation passed: cancel preserves attendance draft, approved exit continues to where the person was going, browser hash back, case route, busy guard and clean navigation without questions.');
