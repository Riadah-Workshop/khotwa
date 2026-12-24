import {UI_EN} from './ui-translations';
import {WORKSPACE_GROUPS} from './navigation';
export const SERVICE_CATALOG=[
 {id:'student-movements',label:'القبول والنقل',keywords:'قبول الطلاب الجدد نقل من إلى المدرسة admissions incoming outgoing transfer'},
 {id:'platform-papers',label:'أوراق عدم التفاعل',keywords:'منصة أوراق توقيع موقعة أعيدت لم تعد متابعة'},
 {id:'incidents',label:'الوقائع والإسعافات',keywords:'سقوط إصابة حادث إسعاف هلال أحمر مستشفى محضر واقعة incident injury first aid'},
 {id:'activities',label:'الرحلات والأنشطة',keywords:'الأنشطة وتقارير الإنجاز موافقات أولياء الأمور موافقات رحلة نشاط ولي أمر طباعة موافق غير موافق whatsapp trip consent permission print مشروع مشاركة تنفيذ إنجاز تقرير شواهد صور activities projects trips achievement report'},
 {id:'evidence',label:'الشواهد',keywords:'شواهد مرفقات مستندات صور تقارير ملف إنجاز evidence portfolio attachments documents'},
 {id:'home',label:'الرئيسية',keywords:'ملخص مؤشرات اليوم'},
 {id:'desk',label:'مساعد الوكيل',keywords:'تنبيهات مهام متابعة لم تعالج معلق'},
 {id:'search',label:'البحث عن طالب',keywords:'ملف الطالب اسم جوال'},
 {id:'students',label:'دليل الطلاب',keywords:'إدارة إضافة تعديل بيانات ارشفة'},
 {id:'file-cards',label:'ملصقات الملفات',keywords:'اسم مدرسة طباعة ستيكر'},
 {id:'barcodes',label:'بطاقات الباركود',keywords:'كود بطاقة حضور طباعة'},
 {id:'attendance',label:'الحضور والغياب',keywords:'حصر غائبون تأخر رصد مسح باركود إشعار'},
 {id:'attendance-reports',label:'تقارير الحضور',keywords:'تقرير إحصاءات رسوم بيانية مقارنة أسبوع شهر فصل دراسي عام نسبة الغياب الحضور مختصر تفصيلي attendance report statistics chart compare term year'},
 {id:'class-late',label:'تأخر الحصص',keywords:'إذن دخول حصص طباعة'},
 {id:'repeated-absence',label:'متكررو الغياب',keywords:'تكرار غائب متابعة'},
 {id:'absence-officers',label:'مسؤولو الغياب',keywords:'مسؤول غياب صلاحية حساب تسجيل الغياب نور تقرير نور absence officer permission account noor'},
 {id:'school-bus',label:'النقل المدرسي',keywords:'حافلة باص نقل سائق مرافق رحلة صعود نزول تنبيه ولي أمر school bus transport driver escort trip boarding'},
 {id:'case',label:'تسجيل حالة',keywords:'استئذان إذن خروج تأخر صباحي مخالفة سلوك إيجابي تعهد تواصل'},
 {id:'batch-cases',label:'تسجيل جماعي',keywords:'مجموعة حالات تأخر طباعة'},
 {id:'today',label:'حالات اليوم',keywords:'يومية اجراءات'},
 {id:'follow',label:'متابعة الطلاب',keywords:'نتيجة معالجة إغلاق إجراء'},
 {id:'repeated',label:'متكررو الحالات',keywords:'تكرار سلوك مخالفة الأكثر استئذان تأخر صباحي تواصل ترتيب مستقل ranking leave late behavior contact'},
 {id:'messages',label:'رسائل الأولياء',keywords:'شكاوى استفسارات طلبات ردود واتساب تواصل'},
 {id:'notifications',label:'إشعارات الأولياء',keywords:'إشعار تنبيه ولي الأمر التطبيق إعلان صندوق الوارد توجيه رسالة notification inbox announcement alert parents'},
 {id:'leave-requests',label:'طلبات الاستئذان',keywords:'استئذان ولي الأمر موافقة رفض خروج اذن leave permission request parent approve decline'},
 {id:'family-notes',label:'ملاحظات الأسر',keywords:'ملاحظات ولي الأمر حالة صحية نفسية حساسية نظام غذائي ظرف أسري جهات اتصال طوارئ parent notes health allergy diet mental emergency contacts family'},
 {id:'complaints',label:'الشكاوى',keywords:'شكوى ولي الأمر ضرب اعتداء ألفاظ سيئة تنمر مضايقة تحقيق رد تذكرة complaint hit bullying bad words investigation ticket reply'},
 {id:'family-portal',label:'الحضانة والأفكار',keywords:'حضانة ولاية صك حضانة طلاق حالة اجتماعية من يستلم الطالب أفكار اقتراحات تواصل صندوق الأفكار custody guardianship deed divorce social pick-up ideas suggestions contact'},
 {id:'absence-notices',label:'إبلاغات الغياب',keywords:'إبلاغ غياب ولي الأمر عذر مرض مستشفى سفر موعد مرفق تقرير طبي absence notice excuse sick hospital travel parent informed attachment'},
 {id:'visitors',label:'زوار المدرسة',keywords:'زيارة بوابة استقبال ولي الأمر رمز QR تسجيل زائر'},
 {id:'parents',label:'بوابة ولي الأمر',keywords:'حسابات أسرة تفعيل أبناء'},
 {id:'reports',label:'التقارير',keywords:'طباعة يومي أسبوعي شهري إحصائيات تصدير'},
 {id:'harvest',label:'حصاد خطوة',keywords:'إنجاز أعمال ملخص'},
 {id:'honor',label:'مرشحو التكريم',keywords:'شهادة طلاب منتظمون وسام أوسمة الحضور الانضباط'},
 {id:'improvement',label:'بطل التحسّن',keywords:'تحسن شهادة تشجيع'},
 {id:'settings',label:'الإعدادات',keywords:'استعادة نسخة مدرسة مستخدم تطبيق'},
] as const;
export type ServiceId=typeof SERVICE_CATALOG[number]['id'];
export type TextSize='normal'|'medium'|'large';
export type WorkspacePreferences={favorites:ServiceId[];recent:ServiceId[];textSize:TextSize};
export const DEFAULT_PREFERENCES:WorkspacePreferences={favorites:['search','attendance','case','messages'],recent:[],textSize:'medium'};
/** Ids that used to be a service of their own and were merged into another one; saved favourites and recent pages still carry them. */
export const LEGACY_SERVICE_IDS:Record<string,string>={'trip-consents':'activities'};
export function serviceById(id:string){return SERVICE_CATALOG.find(item=>item.id===id);}
export function normalizeServiceSearch(text:string){return text.normalize('NFKC').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[\u064B-\u065F\u0670\u0640]/g,'').toLowerCase().trim();}
export function searchServices(query:string,language:'ar'|'en'='ar'){const words=normalizeServiceSearch(query).split(/\s+/).filter(Boolean);return SERVICE_CATALOG.filter(item=>{const group=WORKSPACE_GROUPS.find(g=>(g.pages as readonly string[]).includes(item.id));const text=normalizeServiceSearch(item.label+' '+item.keywords+' '+(group?.label||'')+' '+(UI_EN[item.label]||'')+' '+(UI_EN[group?.label||'']||'')+' '+(SERVICE_EN_KEYWORDS[item.id]||''));return words.every(word=>text.includes(word));});}
export function parsePreferences(raw:string|null):WorkspacePreferences{
 if(!raw)return {...DEFAULT_PREFERENCES,favorites:[...DEFAULT_PREFERENCES.favorites],recent:[]};
 try{const data=JSON.parse(raw);const clean=(v:unknown,max:number)=>Array.isArray(v)?[...new Set(v.map(x=>typeof x==='string'?LEGACY_SERVICE_IDS[x]??x:x).filter((x):x is ServiceId=>typeof x==='string'&&!!serviceById(x)))].slice(0,max):[];return {favorites:Array.isArray(data.favorites)?clean(data.favorites,4):[...DEFAULT_PREFERENCES.favorites],recent:clean(data.recent,3),textSize:['normal','medium','large'].includes(data.textSize)?data.textSize:'medium'};}catch{return parsePreferences(null);}
}
export function recentWithVisit(recent:ServiceId[],page:string):ServiceId[]{return serviceById(page)?[page as ServiceId,...recent.filter(id=>id!==page)].slice(0,3):recent;}

const SERVICE_EN_KEYWORDS:Record<string,string>={activities:'trip trips activity activities consent consents parent permission print achievement report',case:'leave permission early departure late morning behavior undertaking warning contact incident',attendance:'absence absent attendance register scan barcode late',desk:'tasks notifications pending followup assistant schedule due appointment overdue موعد مواعيد متابعة',messages:'complaints inquiries questions reply whatsapp parent',notifications:'notify notification alert announcement inbox app push parent message category',settings:'restore backup language school settings',parents:'family children login accounts password',honor:'awards medal badge attendance conduct certificate recognition',improvement:'progress improvement punctuality',visitors:'visitor visit entry exit gate reception qr code portal register'};
