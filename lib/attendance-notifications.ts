export const ATTENDANCE_NOTIFICATION_KINDS=['attendance-notification-opened','attendance-notification-sent'] as const;
export type NotificationEvent={studentId:string;kind:string;notes:string;createdAt:string;actor:string};
/** `informed`: the parent told the school about the absence beforehand (an absence notice), so there is nobody to notify. A confirmed message still comes first. The note's text is NOTIFIED_NOTE of lib/notified-note.ts (kept as a literal here: the old test loaders load this file without any import). */
export function attendanceNotification(record:{id:string;studentId:string;date:string;notes?:string},events:NotificationEvent[]){
 let latest:NotificationEvent|undefined,sent:NotificationEvent|undefined;
 for(const event of events){if(event.studentId!==record.studentId||!ATTENDANCE_NOTIFICATION_KINDS.includes(event.kind as any))continue;try{const payload=JSON.parse(event.notes);if(payload.attendanceId!==record.id||payload.date!==record.date)continue;}catch{continue;}if(!latest||event.createdAt>latest.createdAt)latest=event;if(event.kind==='attendance-notification-sent'&&(!sent||event.createdAt>sent.createdAt))sent=event;}
 return {status:sent?'sent':record.notes==='أبلغ ولي الأمر بالغياب'?'informed':latest?'opened':'none',event:sent||latest} as const;
}
export function notificationLabel(status:string){return status==='sent'?'إرسال مؤكد يدويًا':status==='informed'?'ولي الأمر أبلغ المدرسة — لا حاجة للتواصل':status==='opened'?'فُتح واتساب — لم يؤكد الإرسال':'لم يتم إشعاره';}
