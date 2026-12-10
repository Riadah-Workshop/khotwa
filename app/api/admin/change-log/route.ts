import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {jsonPrivate as json} from '../../../../lib/api-response';
import {CHANGE_LOG_RETENTION_DAYS,CHANGE_PAGE_MAX,listChanges,validChangeFilter,type ChangeFilter} from '../../../../lib/change-log';
export const dynamic='force-dynamic';
// The change log (lib/change-log.ts): who changed what and when. Read-only, and for the system administrator alone; no route edits or removes a row.
//   GET /api/admin/change-log?from=YYYY-MM-DD&to=YYYY-MM-DD&role=&schoolId=&actor=&action=&q=&cursor=&limit=
export async function GET(req:Request){
 if((await getKhotwaAccess())?.role!=='main_admin')return json({error:'صلاحية مدير النظام فقط'},403);
 const p=new URL(req.url).searchParams,get=(name:string)=>(p.get(name)||'').trim();
 const filter:ChangeFilter={from:get('from'),to:get('to'),role:get('role'),schoolId:get('schoolId'),actor:get('actor'),action:get('action'),q:get('q'),cursor:get('cursor')};
 const limit=Number(get('limit')||'0');
 if(!validChangeFilter(filter)||!Number.isInteger(limit)||limit<0||limit>CHANGE_PAGE_MAX||(filter.from&&filter.to&&filter.from>filter.to))return json({error:'طلب غير صحيح'},400);
 filter.limit=limit||undefined;
 try{
  const db=env.DB!;
  const [page,schools]=await Promise.all([listChanges(db,filter),db.prepare('SELECT id,name FROM khotwa_schools WHERE id<>? ORDER BY name').bind('default').all<{id:string;name:string}>()]);
  return json({...page,schools:schools.results,retentionDays:CHANGE_LOG_RETENTION_DAYS});
 }catch{return json({error:'تعذر تحميل سجل التغييرات. تأكد من تطبيق ترحيلات قاعدة البيانات (0042).'},503);}
}
