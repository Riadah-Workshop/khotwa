// Keep existing page hashes so bookmarked links and workflow shortcuts still work.
export const WORKSPACE_GROUPS = [
 {id:'home',label:'الرئيسية',description:'ملخص اليوم والمساعد',defaultPage:'home',pages:['home','desk']},
 {id:'students',label:'الطلاب',description:'البحث والملفات والبطاقات',defaultPage:'search',pages:['search','students','student-movements','file-cards','barcodes']},
 {id:'attendance',label:'الحضور والانصراف',description:'الحصر والتأخر والغياب',defaultPage:'attendance',pages:['attendance','attendance-reports','class-late','repeated-absence','absence-officers','school-bus']},
 {id:'cases',label:'الحالات والمتابعة',description:'تسجيل الحالات ومتابعتها',defaultPage:'case',pages:['case','platform-papers','incidents','batch-cases','today','follow','repeated']},
 {id:'communication',label:'التواصل والزوار',description:'الرسائل والزوار وحسابات الأولياء',defaultPage:'messages',pages:['messages','group-message','notifications','leave-requests','absence-notices','family-notes','complaints','family-portal','visitors','parents']},
 {id:'activities',label:'الرحلات والأنشطة',description:'موافقات الأولياء بأسماء الطلاب',defaultPage:'activities',pages:['activities']},
 {id:'reports',label:'التقارير',description:'التقارير والحصاد والتكريم',defaultPage:'reports',pages:['reports','harvest','honor','improvement','evidence']},
] as const;
export function workspaceGroup(page:string,studentProfile=false){
 if(page==='trip-consents')page='activities';
 if(studentProfile)return WORKSPACE_GROUPS[1];
 return WORKSPACE_GROUPS.find(group=>(group.pages as readonly string[]).includes(page));
}
