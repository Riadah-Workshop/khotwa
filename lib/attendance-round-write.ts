// The write of one class's attendance for one day, as ONE database batch: claim the round by its revision, write every student's row, mark the
// round complete when nobody is left unmarked, keep the repeated-absence follow-ups in step, and leave an audit row. It is the same set of
// statements app/api/data/route.ts runs for "attendance" (that route was left untouched on purpose); the absence officer's route uses this copy so
// a class marked by the officer looks exactly like a class marked by Student Affairs to every report.
import {roundId,attendanceId,roundClaimSql,recordWriteSql} from './attendance';
import {absenceQualificationSql} from './repeated-absence';

export type RoundRecord={studentId:string;name:string;status:string;notes:string};
export type RoundInput={day:string;grade:string;classroom:string;revision:number;records:readonly RoundRecord[];actor:string;actorId:string;now:string};

const followSyncSql=(qualification:string)=>`INSERT INTO absence_followups (student_id,status,total_count,last_absent,contact_status,notes,actor,updated_at) SELECT a.student_id,'open',a.cnt,a.last,'none','',?,? FROM (SELECT student_id,COUNT(*) AS cnt,MAX(date) AS last FROM attendance WHERE status='absent' GROUP BY student_id HAVING ${qualification}) a WHERE a.student_id IN (SELECT student_id FROM attendance WHERE round_id=?) AND EXISTS(SELECT 1 FROM attendance_rounds WHERE id=? AND commit_token=?) ON CONFLICT(student_id) DO UPDATE SET total_count=excluded.total_count,last_absent=excluded.last_absent,status=CASE WHEN (excluded.last_absent>absence_followups.last_absent OR excluded.total_count>absence_followups.total_count) THEN 'open' ELSE absence_followups.status END,contact_status=CASE WHEN (excluded.last_absent>absence_followups.last_absent OR excluded.total_count>absence_followups.total_count) THEN 'none' ELSE absence_followups.contact_status END,actor=CASE WHEN excluded.total_count>absence_followups.total_count THEN excluded.actor ELSE absence_followups.actor END,updated_at=CASE WHEN excluded.total_count>absence_followups.total_count THEN excluded.updated_at ELSE absence_followups.updated_at END`;
const correctFollowSql=()=>`UPDATE absence_followups SET total_count=(SELECT COUNT(*) FROM attendance WHERE student_id=absence_followups.student_id AND status='absent'),last_absent=COALESCE((SELECT MAX(date) FROM attendance WHERE student_id=absence_followups.student_id AND status='absent'),last_absent),actor=CASE WHEN total_count<>(SELECT COUNT(*) FROM attendance WHERE student_id=absence_followups.student_id AND status='absent') THEN ? ELSE actor END,updated_at=CASE WHEN total_count<>(SELECT COUNT(*) FROM attendance WHERE student_id=absence_followups.student_id AND status='absent') THEN ? ELSE updated_at END,status=CASE WHEN (SELECT COUNT(*) FROM attendance WHERE student_id=absence_followups.student_id AND status='absent')<3 THEN 'done' ELSE status END WHERE student_id IN (SELECT student_id FROM attendance WHERE round_id=?) AND EXISTS(SELECT 1 FROM attendance_rounds WHERE id=? AND commit_token=?)`;

/** The statements of the batch; the caller runs them with batch() and checks that the first one changed exactly one row (the claim won). */
export function roundStatements(db:D1Database,input:RoundInput):D1PreparedStatement[]{
 const rid=roundId(input.day,input.grade,input.classroom),token=crypto.randomUUID(),next=input.revision+1;
 const claim=db.prepare(roundClaimSql()).bind(rid,input.day,input.grade,input.classroom,next,input.records.length,input.actor,input.actorId,input.now,token,input.revision,rid,input.revision,input.revision);
 const writes=input.records.map(r=>db.prepare(recordWriteSql()).bind(attendanceId(input.day,r.studentId),rid,r.studentId,input.day,r.name,input.grade,input.classroom,r.status,r.notes,input.actor,input.actorId,input.now,rid,token,rid,token));
 const audit=db.prepare('INSERT INTO attendance_audit (id,round_id,revision,actor,actor_id,saved_at,summary) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM attendance_rounds WHERE id=? AND commit_token=?)').bind(crypto.randomUUID(),rid,next,input.actor,input.actorId,input.now,JSON.stringify(input.records.map(r=>({studentId:r.studentId,status:r.status,notes:r.notes}))),rid,token);
 const completed=input.records.every(r=>r.status!=='unmarked')?1:0;
 const finish=db.prepare('UPDATE attendance_rounds SET completed=? WHERE id=? AND commit_token=?').bind(completed,rid,token);
 const followSync=db.prepare(followSyncSql(absenceQualificationSql('attendance.student_id'))).bind(input.actor,input.now,rid,rid,token);
 const correctFollow=db.prepare(correctFollowSql()).bind(input.actor,input.now,rid,rid,token);
 return [claim,...writes,finish,followSync,correctFollow,audit];
}
