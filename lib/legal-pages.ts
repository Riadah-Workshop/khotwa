import {escapeHtml} from './html-escape.ts';
/**
 * The privacy policy (/privacy) and the terms of use (/terms): public pages anyone can open without signing in, in Arabic (the
 * default) and English (?lang=en). The App Store and Google Play ask for these addresses, and the sign-in pages and the apps link to them.
 *
 * They are built as plain HTML by the gateway (lib/standalone-auth.ts), like the sign-in pages, so they load fast, need nothing from
 * the app and run no script at all (their Content-Security-Policy allows none).
 *
 * DRAFT. Every fact that is not in the code (the company, where the server is, how long records are kept, contacts, dates) is a
 * placeholder written as [TO FILL: …], shown highlighted on the page. Fill them in, have a lawyer review the text, then set
 * LEGAL_DRAFT to false. scripts/test-legal-pages.mjs checks both languages have the same sections and lists what is still to fill.
 * What the pages say about data, who sees it and who receives it was read from the code (December 2026); when a feature changes how
 * personal data is kept or shared, change these pages in the same pull request.
 */

/** While true, both pages carry a banner saying the text is a draft under review. */
export const LEGAL_DRAFT = true;

export type LegalLanguage = 'ar' | 'en';
type Block = string | {list: string[]};
type Section = {id: string; title: string; body: Block[]};
export type LegalDocument = {title: string; updated: string; intro: string[]; sections: Section[]};

const FILL = /\[TO FILL: [^\]]+\]/g;

// ---- privacy policy -----------------------------------------------------------------------------------------------------------------

export const PRIVACY: Record<LegalLanguage, LegalDocument> = {
 ar: {
  title: 'سياسة الخصوصية',
  updated: 'تاريخ السريان: [TO FILL: تاريخ سريان السياسة]. آخر تحديث: [TO FILL: تاريخ آخر تحديث].',
  intro: [
   'خطوة نظام لإدارة شؤون الطلاب في المدارس السعودية، يعمل على الموقع وتطبيقي iPhone وAndroid. تشرح هذه الصفحة بلغة واضحة ما البيانات التي يحفظها خطوة، ولماذا، ومن يطّلع عليها، وأين تُحفظ، وكيف تطلب الاطلاع عليها أو تصحيحها أو حذفها.',
   'كثير من هذه البيانات عن أطفال، لذلك نتعامل معها بعناية خاصة. ويخضع ذلك لنظام حماية البيانات الشخصية في المملكة العربية السعودية ولوائحه.',
  ],
  sections: [
   {id: 'roles', title: '1. من نحن ومن يقرر', body: [
    'يقدّم خدمة خطوة ويشغّلها [TO FILL: الاسم النظامي للشركة ورقم السجل التجاري والعنوان] (ونشير إليها في هذه الصفحة بـ«نحن»).',
    {list: [
     'المدرسة هي التي تقرر ما يُدخل في خطوة من بيانات طلابها وأولياء أمورهم ومنسوبيها وزوارها، ولأي غرض يُستخدم.',
     'ونحن نقدّم الخدمة للمدرسة ونعالج هذه البيانات نيابة عنها ووفق تعليماتها، ولا نستخدمها إلا لتشغيل خطوة.',
     'لا يوجد في خطوة تسجيل عام، ولا يستطيع أحد أن ينشئ حسابًا لنفسه. تُنشأ الحسابات من المدرسة أو من مشغّل النظام فقط، لمنسوبي المدرسة ولأولياء الأمور الذين تسجّلهم المدرسة ولمنسوبي المقصف.',
     '[TO FILL: تأكيد أن المدرسة هي «جهة التحكم» وأن الشركة «جهة معالجة» بحسب نظام حماية البيانات الشخصية، وأن اتفاقية معالجة بيانات تُوقّع مع كل مدرسة، وتحديد المسؤول عن سجلات الخدمة نفسها (سجلات الدخول وسجل التغييرات وتقارير الأعطال)]',
    ]},
   ]},
   {id: 'data', title: '2. البيانات التي يحفظها خطوة', body: [
    'نصف هنا ما يحفظه النظام فعلًا، مقسّمًا حسب الفئة.',
    'الطلاب (تدخلها المدرسة يدويًا أو من ملف استيراد):',
    {list: [
     'الاسم والصف والفصل، وهل الطالب نشط أو مؤرشف، وملاحظات يكتبها منسوبو المدرسة.',
     'اسم ولي الأمر ورقم جواله.',
     'الحضور والغياب والتأخر لكل يوم مع الملاحظات ومن سجّله.',
     'الحالات: التأخر الصباحي والتأخر عن الحصة والاستئذان والمخالفات السلوكية والسلوك الإيجابي والوقائع والإسعافات والتواصل مع ولي الأمر وغيرها، مع متابعتها وسجل التعديلات عليها.',
     'ربط الإخوة كأسرة واحدة.',
     'الرحلات والأنشطة المسجل فيها الطالب، وردّ ولي الأمر كما سجّلته المدرسة أو كما أرسله من التطبيق، وحضوره يومها.',
     'القبول والتحويل، والأوراق المسلّمة، والتكريم والأوسمة، ومواعيد المتابعة، والشواهد (ملفات PDF أو صور يرفعها منسوبو المدرسة).',
     'ملف الرعاية (اطّلاع محدود، انظر القسم 5): ملاحظات صحية وأسرية واقتصادية وتعليمية وعامة، وجهة اتصال للطوارئ (الاسم وصلة القرابة ورقم الجوال).',
     'إن استخدمت المدرسة المقصف (فسحتي): محفظة الطالب (الرصيد والحد اليومي والشهري والأصناف المسموحة) ومشترياته وعمليات الشحن والاشتراكات، وبطاقة برمز.',
    ]},
    'أولياء الأمور:',
    {list: [
     'رقم الجوال (وهو اسم الدخول) وكلمة المرور محفوظة بصيغة مشفّرة غير قابلة للاسترجاع، والمدارس والأبناء المرتبطون بهذا الرقم.',
     'بريد إلكتروني اختياري يضيفه ولي الأمر من بوابته ليستعيد به كلمة المرور إن نسيها وليصله به تنبيه أمني. لا يُحفظ إلا بعد أن يفتح ولي الأمر رابطًا يصل إلى البريد نفسه، ويُطلب فيه إدخال كلمة المرور الحالية. ولا يراه منسوبو المدرسة.',
     'طلبات الاستئذان التي يرسلها ولي الأمر (الابن والتاريخ والسبب) وردّ المدرسة عليها.',
     'أعذار الغياب وإبلاغاته التي يرسلها ولي الأمر: الابن ونوع الغياب (موعد في مستشفى أو مستوصف، أو إجازة مرضية، أو سفر، أو ظرف أسري، أو سبب آخر) والأيام والسبب الذي يكتبه إن شاء، ومرفق اختياري مثل تقرير طبي (ملف PDF أو JPG واحد حتى 2 ميجابايت)، واسم أول من اطّلع عليه في المدرسة.',
     'ردّ ولي الأمر على الرحلات والأنشطة التي ترسلها المدرسة للموافقة (موافق، أو غير موافق مع السبب والملاحظة)، وتفاصيل النشاط كما وصلته (المكان والأوقات والمشرف والتكلفة وطريقة الدفع). لا يتم أي دفع عبر خطوة.',
     'جهات الاتصال للطوارئ التي يضيفها ولي الأمر لابنه (الاسم وصلة القرابة ورقم الجوال، حتى ست)، وملاحظاته عن ابنه (صحية، أو حساسية، أو غذائية، أو نفسية، أو تعليمية، أو اجتماعية، أو أسرية، أو غيرها، حتى عشرين)، واختياره لكل ملاحظة هل تُعرض على المقصف.',
     'الشكاوى التي يرفعها ولي الأمر عن ابنه: نوعها وشرحها، واليوم والمكان ومن شارك فيها كما يعرفهم الطفل إن ذكرها، والمحادثة بينه وبين المدرسة على الشكوى نفسها.',
     'الرسائل المرسلة عبر نموذج التواصل مع المدرسة، وأغلبها من أولياء الأمور: اسم الطالب وصفه، ورقم جوال المرسل وصفته، ونوع الرسالة (مثل شكر لمعلم مع اسم المعلم)، ونصها وأي صورة مرفقة بها؛ وما تفعله المدرسة بكل رسالة: حالتها وملاحظات المنسوبين والردود المرسلة عبر واتساب. تُحفظ هذه الرسائل لدى الخدمة الخارجية المذكورة في القسم 5، لا في قاعدة بيانات خطوة نفسها.',
     'الإشعارات التي ترسلها المدرسة، وهل قُرئت.',
     'في تطبيقي iPhone وAndroid، إن سمح ولي الأمر بالتنبيهات: رمز التنبيهات الذي تعطيه Apple أو Google للجهاز.',
     'شحن محفظة المقصف: صورة إيصال التحويل البنكي (صورة أو PDF)، أو الدفع الإلكتروني (المبلغ والحالة ومرجع مزوّد الدفع). تُكتب بيانات البطاقة في صفحة مزوّد الدفع، ولا تصل إلى خطوة أبدًا.',
    ]},
    'منسوبو المدرسة (وكيل شؤون الطلاب ومدير المدرسة ومسؤول الغياب) ومنسوبو المقصف:',
    {list: [
     'الاسم والبريد الإلكتروني والمدرسة والدور، وكلمة المرور بصيغة مشفّرة، وتواريخ الدعوة والتفعيل، وهل وصلت رسالة الدعوة.',
     'قد يدخل منسوبو المقصف برقم الجوال أو رقم الهوية أو الإقامة. ويُسجَّل وقت وصولهم إلى المقصف ومغادرتهم والمسافة عنه عند الوصول. يُفحص موقع الجهاز للتأكد من الحضور ولا تُحفظ الإحداثيات.',
    ]},
    'الزوار (بوابة الزوار في المدرسة): الاسم ورقم الجوال وسبب الزيارة ومن يريد مقابلته، واسم الابن وفصله إن كانت الزيارة بخصوص طالب، وما يكتبه من تفاصيل، وأوقات الدخول والمقابلة والمغادرة.',
    'سجلات تحفظها الخدمة لكل من يسجّل الدخول:',
    {list: [
     'سجل الدخول: الوقت والدور والمدرسة، ومن الموقع أو التطبيق، وإصدار التطبيق. يُحذف بعد 180 يومًا. لا يُحفظ فيه موقع ولا عنوان IP ولا معرّف جهاز.',
     'سجل التغييرات: من أجرى التغيير (الاسم والبريد أو الجوال والدور والمدرسة) ومتى، وفي أي شاشة، وعلى أي سجلات، وهل نجح.',
     'تقارير الأعطال: رسالة الخطأ والصفحة والدور ونسخة الموقع أو التطبيق ونظام التشغيل. ومن تطبيق Android القديم الذي يعرض الموقع داخل التطبيق أيضًا: طراز الجهاز وإصدار النظام والتطبيق، وهل أذونات الموقع والتنبيهات والكاميرا مفعّلة.',
    ]},
   ]},
   {id: 'use', title: '3. كيف نستخدم البيانات', body: [
    {list: [
     'لتشغيل عمل المدرسة في خطوة: تسجيل الحضور والحالات ومتابعتها، وعرض بيانات الأبناء لأولياء أمورهم، والرد على طلبات الاستئذان، وتسجيل الزوار، وإدارة الرحلات والمقصف.',
     'لإيصال ما يرسله ولي الأمر إلى المدرسة: إبلاغات الغياب (فيظهر الطالب غائبًا في قائمة اليوم دون اتصال بالأسرة)، وردوده على الرحلات والأنشطة، والشكاوى والرد عليها، وجهات الطوارئ والملاحظات.',
     'لتسجيل الدخول وحماية الحسابات.',
     'لإرسال الرسائل التي تحتاجها الخدمة بالبريد: الدعوات، واستعادة كلمة المرور (ومنها لولي الأمر الذي أضاف بريده)، وتأكيد تغيير البريد أو إضافته، والتنبيه عند تغيير كلمة المرور، وتنبيهات وصول منسوبي المقصف إن فعّلها مدير المقصف.',
     'لإصلاح الأعطال والمحافظة على عمل الخدمة.',
    ]},
    'لا نبيع البيانات الشخصية، ولا نستخدمها للإعلانات، ولا يتتبّع خطوة الأشخاص عبر التطبيقات أو المواقع الأخرى، ولا يحتوي على إعلانات أو أدوات تحليل من جهات أخرى.',
   ]},
   {id: 'children', title: '4. بيانات الأطفال وموافقة ولي الأمر', body: [
    {list: [
     'تُدخل المدرسة بيانات الطلاب في إطار عملها التعليمي. [TO FILL: تأكيد الأساس النظامي الذي تعتمد عليه المدرسة لكل نوع من بيانات الطلاب، والحالات التي تلزم فيها موافقة ولي الأمر بحسب النظام (مثل الملاحظات الصحية وملف الرعاية)، وكيف تحصل المدرسة على الموافقة وتوثّقها]',
     'ليس للطلاب حسابات في خطوة. يدخل ولي الأمر برقم الجوال الذي سجّلته المدرسة لابنه.',
     'يرى ولي الأمر أبناءه فقط: من يحمل سجلّه رقم جواله وربطته المدرسة بحسابه. ويرى الحضور والغياب وملخص الحالات (النوع والتاريخ وحالة المتابعة ووقت الحضور أو الخروج)، ولا يرى ملاحظات المنسوبين أو ملف الرعاية.',
     'التنبيهات التي تظهر على شاشة قفل الجوال لا تذكر اسم الطالب ولا سبب الإشعار؛ التفاصيل داخل التطبيق فقط.',
     'ما يكتبه ولي الأمر عن ابنه، مثل ملاحظة صحية أو حساسية أو تقرير طبي مرفق بإبلاغ غياب أو شكوى، يرسله باختياره، ولا يطّلع عليه إلا من يذكرهم القسم 5. ولا يرسل خطوة أيًّا منه إلى جهة خارجية.',
     'لولي الأمر أن يطلب الاطلاع على بيانات ابنه أو تصحيحها أو حذفها كما في القسم 8.',
    ]},
   ]},
   {id: 'access', title: '5. من يطّلع على البيانات', body: [
    'داخل المدرسة، حسب الدور:',
    {list: [
     'وكيل شؤون الطلاب: سجلات طلاب مدرسته بما فيها ملف الرعاية، وينجز العمل اليومي.',
     'مدير المدرسة: يطّلع على سجلات مدرسته وتقاريرها دون أن يغيّرها، ولا يفتح ملف الرعاية.',
     'مسؤول الغياب: قوائم فصول اليوم فقط لتسجيل الحضور صباحًا.',
     'ولي الأمر: أبناؤه المرتبطون به فقط.',
     'منسوبو المقصف: طلاب المقصف ومحافظهم والمبيعات والمخزون، دون سجلات شؤون الطلاب.',
     'مدير النظام (من فريقنا): يدير المدارس والحسابات، ويستطيع فتح بيانات أي مدرسة بما فيها ملف الرعاية، للدعم والاستعادة والحذف. [TO FILL: من يملك صلاحية مدير النظام لدى الشركة والضوابط التي تحكم استخدامها]',
    ]},
    'ما يرسله ولي الأمر:',
    {list: [
     'إبلاغات الغياب ومرفقاتها، والشكاوى، وجهات الطوارئ والملاحظات: يطّلع عليها وكيل شؤون الطلاب في مدرسة الابن ومدير النظام فقط. ولا يراها مدير المدرسة؛ وتظهر في لوحته أعدادًا فقط (كم ورد منها في الفترة وكم قُرئ أو أُجيب)، دون محتواها.',
     'مسؤول الغياب يرى فقط أن ولي الأمر أبلغ بغياب الطالب، دون السبب أو الملاحظة أو المرفق.',
     'المقصف يرى عند مسح بطاقة الطالب الملاحظات التي اختار ولي الأمر عرضها على المقصف فقط (نوعها ونصها)، ولا يرى غيرها ولا جهات الطوارئ ولا أي رقم جوال. تبدأ ملاحظات الحساسية والغذاء مختارةً للعرض، ولولي الأمر إلغاء ذلك لأي ملاحظة في أي وقت فتختفي من المقصف فورًا.',
     'ما يرد في الشكوى من «من شارك فيها» لا يراه إلا وكيل شؤون الطلاب، والملاحظات الداخلية التي يكتبها على الشكوى لا يراها ولي الأمر.',
     'المرفقات تُحفظ في مخزن الملفات، ولا تُفتح إلا لولي الأمر صاحب الإبلاغ ولمنسوبي المدرسة المذكورين أعلاه.',
    ]},
    'بين المدارس: تُحفظ بيانات كل مدرسة في جداول مستقلة، وتُحدَّد المدرسة من جلسة الدخول الموقّعة لا مما يرسله المتصفح، فلا يرى منسوبو مدرسة بيانات مدرسة أخرى. وولي الأمر الذي له أبناء في أكثر من مدرسة يرى كل ابن ضمن مدرسته.',
    'خارج خطوة، لا تصل البيانات إلا إلى هذه الجهات، وبالقدر اللازم فقط:',
    {list: [
     'البريد الإلكتروني: تُرسل الرسائل عبر [TO FILL: مزوّد البريد المستخدم؛ يدعم النظام خادم بريد SMTP (الافتراضي Hostinger) أو خدمة Resend]، ويصله عنوان المستلم ونص الرسالة.',
     'خدمة التنبيهات من Apple: لتنبيهات iPhone، ويصلها رمز الجهاز ونص قصير لا يذكر اسم أي طالب.',
     'خدمة Firebase Cloud Messaging من Google: لتنبيهات Android، ويصلها رمز الجهاز ونص قصير لا يذكر اسم أي طالب.',
     'مزوّد الدفع Moyasar: فقط إن فُعّل شحن محفظة المقصف إلكترونيًا، ويصله المبلغ ومرجع قصير، ولا يصله جوال ولي الأمر ولا اسم الطالب ولا المدرسة.',
     'واتساب: حين يختار منسوب المدرسة إبلاغ ولي الأمر عبر واتساب، يفتح خطوة تطبيق واتساب على جهاز المنسوب برسالة جاهزة (قد تتضمن اسم الطالب وغيابه) ورقم ولي الأمر، ويرسلها المنسوب من حسابه، وكذلك الردود على الرسائل الواردة عبر نموذج التواصل مع المدرسة. لا يرسل خطوة رسائل واتساب بنفسه.',
     'OpenStreetMap: خريطة المقصف تحمّل صور الخريطة من خوادم OpenStreetMap، فيصلها عنوان IP للجهاز الذي يعرض الخريطة.',
     'تطبيق Android: يقرأ الرموز (الباركود) بمكتبة ML Kit من Google على الجهاز نفسه، ولا تُرسل صور الكاميرا إلى أي جهة. [TO FILL: تأكيد ما تجمعه Google عبر ML Kit]',
     'خدمة خارجية قديمة تستقبل الرسائل المرسلة عبر نموذج التواصل مع المدرسة (الموصوفة في القسم 2) وسجلات زوار قديمة، وتحفظها مع صورها وسجل التعامل معها، مربوطة بالمدرسة الأصلية فقط ولا تعمل إلا إن ضُبطت. [TO FILL: هل تُستخدم هذه الخدمة الخارجية في التشغيل الفعلي ومن يشغّلها، أو إزالتها]',
     'مزوّد الاستضافة الذي يعمل عليه الخادم: [TO FILL: اسم مزوّد الاستضافة].',
     'الجهات الرسمية حين يلزم النظام بذلك.',
    ]},
    'يستطيع منسوبو المدرسة تنزيل التقارير وملفات PDF وExcel والنسخة الاحتياطية لمدرستهم. والنسخة التي تُنزَّل على أجهزتهم مسؤولية المدرسة.',
   ]},
   {id: 'storage', title: '6. أين تُحفظ البيانات', body: [
    'تُحفظ البيانات والملفات المرفوعة في قاعدة بيانات ومخزن ملفات على خادم يديره [TO FILL: مزوّد الاستضافة] في [TO FILL: الدولة والمدينة التي يقع فيها الخادم]. [TO FILL: إن كان الخادم خارج المملكة: الأساس النظامي لنقل البيانات خارجها]',
    'على الجوال: يستطيع تطبيق iPhone حفظ بيانات الدخول على الجهاز نفسه خلف Face ID أو Touch ID (في سلسلة مفاتيح الجهاز فقط، دون iCloud)، ويستطيع تطبيق Android حفظها مشفّرة بمفتاح في مخزن مفاتيح الجهاز لا يُفتح إلا بالبصمة أو بصمة الوجه في الأجهزة التي تدعمها (دون نسخ احتياطي)، ولا تُحفظ بيانات دخول مدير النظام أبدًا. ويحفظ التطبيق اللغة المختارة.',
   ]},
   {id: 'retention', title: '7. مدة الاحتفاظ', body: [
    'ما يحدده النظام اليوم:',
    {list: [
     'جلسة الدخول تنتهي بعد 12 ساعة، أو بعد 30 يومًا على الأكثر إن اختار صاحبها «تذكرني على هذا الجهاز» أو دخل من التطبيق (أما مدير النظام فتنتهي جلسته بعد 12 ساعة دائمًا). رابط استعادة كلمة المرور صالح 30 دقيقة ومرة واحدة، ورابط الدعوة 48 ساعة.',
     'سجل الدخول يُحذف بعد 180 يومًا، وسجل التنبيهات المرسلة بعد 14 يومًا.',
     'الطالب المؤرشف تبقى سجلاته كاملة. والطالب الذي يحذفه مدير النظام يمكن استرجاعه خلال 30 يومًا.',
     'حذف مدرسة يحذف رابط بوابة زوارها وزياراتها وسجلها.',
     'رمز تنبيهات الجوال يُحذف عند تسجيل الخروج أو حذف حساب ولي الأمر. وبريد ولي الأمر يُحذف عند إزالته منه أو عند حذف حسابه، وروابط التأكيد والاستعادة التي لم تُستعمل تنتهي بعد 30 دقيقة.',
     'حذف الطالب أو المدرسة يحذف ما يرتبط به من إبلاغات الغياب ومرفقاتها والشكاوى ومحادثاتها وجهات الطوارئ والملاحظات وردود الرحلات والأنشطة. وإلغاء إبلاغ الغياب قبل يومه الأول يحذفه ويحذف مرفقه. ولولي الأمر تعديل جهات الطوارئ والملاحظات أو حذفها في أي وقت.',
    ]},
    'وما عدا ذلك يبقى ما دامت المدرسة تستخدم خطوة. [TO FILL: مدة الاحتفاظ بكل نوع من السجلات بعد انتقال الطالب أو تخرجه، وبعد توقف المدرسة عن استخدام خطوة، ومدة بقاء النسخ الاحتياطية]',
   ]},
   {id: 'rights', title: '8. حقوقك وكيف تطلبها', body: [
    'بحسب نظام حماية البيانات الشخصية لك أن تعرف كيف تُعالج بياناتك، وأن تطّلع عليها وتحصل على نسخة منها، وأن تطلب تصحيحها أو حذفها، وأن تسحب موافقتك حيث كانت الموافقة هي الأساس.',
    {list: [
     'ولي الأمر: تواصل أولًا مع مدرسة ابنك؛ فهي التي تدير سجلاته وتستطيع تصحيحها في خطوة وطلب حذفها منا. ويمكنك أيضًا مراسلتنا على [TO FILL: بريد أو قناة التواصل الخاصة بالخصوصية]، وسننقل طلبك إلى المدرسة ونساعدها في تنفيذه. وتضيف بريدك أو تغيّره أو تزيله بنفسك من بوابة ولي الأمر (قائمة «المزيد» ثم «البريد الإلكتروني»).',
     'المدرسة: تستطيع طلب نسخة من جميع بيانات مدرستها أو حذفها بمراسلتنا.',
     'منسوبو المدرسة (وكيل شؤون الطلاب ومدير المدرسة ومسؤول الغياب): يغيّر كلٌّ منهم بريده وكلمة مروره من صفحة «حسابي» متى كانت متاحة لحسابه، ومن لا تتاح له يطلب ذلك من مدير النظام.',
     'نرد على الطلبات خلال [TO FILL: مدة الرد على الطلبات بحسب اللائحة].',
    ]},
    'ولك أن تقدّم شكوى إلى الهيئة السعودية للبيانات والذكاء الاصطناعي (سدايا).',
   ]},
   {id: 'security', title: '9. حماية البيانات', body: [
    {list: [
     'كلمات المرور لا تُحفظ كما هي، بل بصيغة مشفّرة مملّحة (PBKDF2-SHA-256) لا يمكن استرجاعها.',
     'يُقفل الدخول باسم المستخدم 15 دقيقة بعد 5 محاولات خاطئة خلال 15 دقيقة. ويستطيع مدير النظام رفع القفل عن أي حساب، ووكيل شؤون الطلاب عن أولياء أمور مدرسته ومسؤولي الغياب فيها.',
     'من يدخل أول مرة بكلمة مرور مؤقتة سلّمتها له المدرسة أو المقصف يُطلب منه تغييرها قبل أي شيء آخر.',
     'جلسة الدخول في ملف تعريف ارتباط آمن (HttpOnly وSecure) موقّع، تنتهي بعد 12 ساعة أو بعد 30 يومًا على الأكثر مع «تذكرني» وفي التطبيق، وتغيير كلمة المرور يُنهي جميع الجلسات.',
     'الاتصال مشفّر (HTTPS)، وكل استجابة تحمل ترويسات أمان.',
     'بيانات كل مدرسة منفصلة عن غيرها، ومن يدخل يرى ما يسمح به دوره فقط، وكل تغيير يُسجَّل.',
    ]},
    'لا يوجد نظام آمن تمامًا. إن وقع حادث يمس البيانات الشخصية فسنبلغ المدارس المتأثرة والجهات المختصة كما يلزم النظام. [TO FILL: التزام الإبلاغ عن الحوادث ومدته]',
   ]},
   {id: 'changes', title: '10. تحديث هذه السياسة', body: [
    'قد نحدّث هذه السياسة عند تغيّر الخدمة أو الأنظمة. سننشر النسخة الجديدة هنا مع تاريخها، ونبلغ المدارس بأي تغيير جوهري قبل سريانه.',
   ]},
   {id: 'contact', title: '11. التواصل معنا', body: [
    'لأي سؤال أو طلب يتعلق بالخصوصية: [TO FILL: بريد التواصل الخاص بالخصوصية]، [TO FILL: العنوان البريدي للشركة].',
   ]},
  ],
 },
 en: {
  title: 'Privacy policy',
  updated: 'Effective date: [TO FILL: effective date]. Last updated: [TO FILL: date of last update].',
  intro: [
   'Khotwa is a student affairs system for Saudi schools, used on the website and in the iPhone and Android apps. This page explains in plain words what Khotwa keeps, why, who can see it, where it is stored, and how to ask to see, correct or delete it.',
   'Much of this information is about children, so we treat it with particular care. It is governed by the Personal Data Protection Law of the Kingdom of Saudi Arabia and its regulations.',
  ],
  sections: [
   {id: 'roles', title: '1. Who we are and who decides', body: [
    'Khotwa is provided and run by [TO FILL: company legal name, commercial registration number and address] (“we” on this page).',
    {list: [
     'The school decides what information about its students, parents, staff and visitors goes into Khotwa and what it is used for.',
     'We provide the service to the school, process that information on its behalf and on its instructions, and use it only to run Khotwa.',
     'Khotwa has no public sign-up: nobody can create an account for themselves. Accounts are created only by the school or by the system operator, for the school’s staff, the parents the school registers, and cafeteria staff.',
     '[TO FILL: confirm that the school is the controller and the company the processor under the Personal Data Protection Law, that a data processing agreement is signed with each school, and who is responsible for the service’s own records (sign-in records, change log, error reports)]',
    ]},
   ]},
   {id: 'data', title: '2. What Khotwa keeps', body: [
    'This is what the system actually stores, by group.',
    'Students (entered by the school by hand or from an import file):',
    {list: [
     'Name, grade and class, whether the student is active or archived, and notes written by school staff.',
     'The guardian’s name and mobile number.',
     'Attendance, absence and lateness for each day, with notes and who recorded them.',
     'Cases: morning lateness, lateness to class, permission to leave, behaviour issues, positive behaviour, incidents and first aid, contacts with the parent and others, with their follow-up and the history of changes.',
     'Siblings linked as one family.',
     'Trips and activities the student is listed for, the parent’s answer as the school recorded it or as the parent sent it from the app, and attendance on the day.',
     'Admissions and transfers, papers handed out, honours and medals, follow-up appointments, and evidence (PDF files or pictures uploaded by school staff).',
     'The care file (restricted, see section 5): health, family, economic, learning and general notes, and an emergency contact (name, relationship, mobile number).',
     'If the school uses the cafeteria (Fushati): the student’s wallet (balance, daily and monthly limits, allowed items), purchases, top-ups and subscriptions, and a card with a code.',
    ]},
    'Parents and guardians:',
    {list: [
     'Mobile number (which is the sign-in name), the password stored only in a one-way hashed form, and the schools and children linked to that number.',
     'An optional e-mail address the parent adds in the portal, to recover the password if it is forgotten and to receive a security notice. It is kept only after the parent opens a link sent to that address, and the current password is asked for. School staff do not see it.',
     'Leave requests the parent sends (child, date, reason) and the school’s answer.',
     'Absence excuses and notices the parent sends: the child, the kind of absence (a hospital or clinic appointment, sick leave, travel, a family matter, or another reason), the days and the reason if the parent writes one, an optional attachment such as a medical report (one PDF or JPG file, up to 2 MB), and the name of the first person at the school who read it.',
     'The parent’s answer to trips and activities the school sends for approval (yes, or no with the reason and a note), and the activity’s details as the parent received them (place, times, supervisor, cost and how to pay). No payment is made through Khotwa.',
     'Emergency contacts the parent adds for their child (name, relationship and mobile number, up to six), the parent’s notes about the child (health, allergy, diet, mental, learning, social, family or other, up to twenty), and the parent’s choice for each note of whether the cafeteria may see it.',
     'Complaints the parent raises about their child: the kind and the explanation, the day, place and who was involved as the child knows them if the parent gives them, and the conversation between the parent and the school on that complaint.',
     'Messages sent through the school’s contact form, mostly by parents: the child’s name and grade, the sender’s mobile number and role, the kind of message (for example thanks to a teacher, with the teacher’s name), the text and any picture attached; and what the school does with each: its status, staff notes and the replies sent by WhatsApp. These messages are kept by the external service named in section 5, not in Khotwa’s own database.',
     'Notifications the school sends, and whether they were read.',
     'In the iPhone and Android apps, if the parent allows notifications: the notification token Apple or Google gives the phone.',
     'Cafeteria wallet top-ups: a picture or PDF of the bank transfer receipt, or an online payment (amount, status and the payment provider’s reference). Card details are typed on the payment provider’s page and never reach Khotwa.',
    ]},
    'School staff (Student Affairs agent, school manager, absence officer) and cafeteria staff:',
    {list: [
     'Name, e-mail, school and role, the password in hashed form, invitation and activation dates, and whether the invitation e-mail was delivered.',
     'Cafeteria staff may sign in with a mobile number or a national ID or Iqama number. The times they arrive at and leave the cafeteria are recorded, with the distance from it on arrival. The phone’s location is checked to confirm presence; the coordinates are not stored.',
    ]},
    'Visitors (the school’s visitor portal): name, mobile number, reason for the visit, whom they want to see, the child’s name and class if the visit is about a student, the details they write, and the times of arrival, meeting and leaving.',
    'Records the service keeps for everyone who signs in:',
    {list: [
     'Sign-in record: time, role, school, website or app, and app version. Deleted after 180 days. It holds no location, IP address or device identifier.',
     'Change log: who made a change (name, e-mail or mobile, role, school), when, on which screen, to which records, and whether it worked.',
     'Error reports: the error message, page, role, website or app version and operating system. From the older Android app that shows the website inside the app also the device model, system and app versions, and whether location, notification and camera permissions are on.',
    ]},
   ]},
   {id: 'use', title: '3. How the information is used', body: [
    {list: [
     'To run the school’s work in Khotwa: recording and following up attendance and cases, showing parents their children’s records, answering leave requests, registering visitors, and running trips and the cafeteria.',
     'To pass on to the school what a parent sends: absence notices (so the child shows as absent on the day’s list without a call to the family), answers to trips and activities, complaints and the school’s replies, and emergency contacts and notes.',
     'To sign people in and keep accounts safe.',
     'To send the e-mails the service needs: invitations, password reset (including for a parent who added an e-mail), confirmation when an e-mail is changed or added, a notice when a password changes, and cafeteria staff arrival notices if a cafeteria administrator switches them on.',
     'To fix problems and keep the service working.',
    ]},
    'We do not sell personal data or use it for advertising. Khotwa does not track people across other apps or websites, and contains no advertising or third-party analytics.',
   ]},
   {id: 'children', title: '4. Children’s data and guardian consent', body: [
    {list: [
     'The school enters student data as part of its educational work. [TO FILL: confirm the legal basis the school relies on for each kind of student data, when a guardian’s consent is required under the law (for example health notes and the care file), and how the school obtains and records it]',
     'Students have no accounts in Khotwa. A parent signs in with the mobile number the school registered for their child.',
     'A parent sees only their own children: those whose record carries the parent’s mobile number and whom the school linked to the parent’s account. They see attendance and a summary of cases (kind, date, follow-up status, arrival or leaving time), not staff notes or the care file.',
     'Notifications shown on a phone’s lock screen never name a child or give the reason; the details are only inside the app.',
     'What a parent writes about their child, such as a health note, an allergy, a medical report attached to an absence notice, or a complaint, is sent by the parent’s own choice and is seen only by the people named in section 5. Khotwa sends none of it to any outside party.',
     'A parent can ask to see, correct or delete their child’s data as described in section 8.',
    ]},
   ]},
   {id: 'access', title: '5. Who can see what', body: [
    'Inside a school, by role:',
    {list: [
     'Student Affairs agent: the records of the school’s students, including the care file, and does the daily work.',
     'School manager: reads the school’s records and reports without changing them, and cannot open the care file.',
     'Absence officer: only today’s class lists, to take attendance in the morning.',
     'Parent: only their own linked children.',
     'Cafeteria staff: the cafeteria’s students, wallets, sales and stock, not student affairs records.',
     'System administrator (our team): manages schools and accounts and can open any school’s data, including care files, for support, restoring backups and deletion. [TO FILL: who at the company holds system administrator access and the rules that govern its use]',
    ]},
    'What a parent sends:',
    {list: [
     'Absence notices and their attachments, complaints, and emergency contacts and notes: seen only by the Student Affairs agent of the child’s school and the system administrator. The school manager does not see them; the manager’s dashboard shows them only as numbers (how many arrived in the period and how many were read or answered), never what they say.',
     'The absence officer sees only that the parent announced the child’s absence, not the reason, the note or the attachment.',
     'The cafeteria, when it scans the child’s card, sees only the notes the parent chose to show the cafeteria (their kind and words), and no other note, emergency contact or mobile number. Allergy and diet notes start out chosen for the cafeteria; the parent can untick any note at any time and it leaves the cafeteria screen at once.',
     'Who was involved, as written in a complaint, is seen only by the Student Affairs agent, and the internal notes the agent writes on a complaint are never shown to the parent.',
     'Attachments are kept in the file store and open only for the parent who sent them and the school staff named above.',
    ]},
    'Between schools: each school’s data is kept in its own separate tables, and the school is taken from the signed sign-in session, never from what a browser sends, so staff of one school cannot see another school’s data. A parent with children in more than one school sees each child under their own school.',
    'Outside Khotwa, information reaches only these parties, and only as much as is needed:',
    {list: [
     'E-mail: messages are sent through [TO FILL: the e-mail provider used; the system supports an SMTP mail server (Hostinger by default) or the Resend service], which receives the recipient’s address and the message.',
     'Apple’s push notification service: for iPhone notifications; it receives the device token and a short text that names no student.',
     'Google’s Firebase Cloud Messaging: for Android notifications; it receives the device token and a short text that names no student.',
     'The payment provider Moyasar: only if online cafeteria top-up is switched on; it receives the amount and a short reference, not the parent’s mobile number, the child’s name or the school.',
     'WhatsApp: when a staff member chooses to notify a parent by WhatsApp, Khotwa opens WhatsApp on the staff member’s device with a prepared message (which can include the child’s name and absence) and the parent’s number, and the staff member sends it from their own account; the same goes for replies to messages sent through the school’s contact form. Khotwa does not send WhatsApp messages itself.',
     'OpenStreetMap: the cafeteria map loads map pictures from OpenStreetMap’s servers, which see the IP address of the device showing the map.',
     'The Android app reads barcodes with Google’s ML Kit library on the phone itself; camera pictures are not sent anywhere. [TO FILL: confirm what Google collects through ML Kit]',
     'An older external service that receives the messages sent through the school’s contact form (described in section 2) and older visitor records, and keeps them with their pictures and handling history; it is linked to the original school only and works only when configured. [TO FILL: whether this external service is used in production and who runs it, or remove it]',
     'The hosting provider the server runs on: [TO FILL: name of the hosting provider].',
     'Public authorities, when the law requires it.',
    ]},
    'School staff can download reports, PDF and Excel files and their school’s backup file. Copies downloaded to their devices are the school’s responsibility.',
   ]},
   {id: 'storage', title: '6. Where it is stored', body: [
    'Data and uploaded files are stored in a database and file storage on a server run by [TO FILL: hosting provider] in [TO FILL: country and city where the server is]. [TO FILL: if the server is outside the Kingdom, the legal basis for transferring data outside it]',
    'On the phone: the iPhone app can keep sign-in details on the phone itself behind Face ID or Touch ID (in this device’s keychain only, not in iCloud), and the Android app can keep them encrypted with a key in the phone’s keystore that only the fingerprint, or a strong face unlock where the phone has one, opens (not backed up); the system administrator’s details are never kept. The app also remembers the chosen language.',
   ]},
   {id: 'retention', title: '7. How long it is kept', body: [
    'What the system sets today:',
    {list: [
     'A sign-in session ends after 12 hours, or after up to 30 days when the person ticks «Keep me signed in» (remember me) or signs in from the app (the system administrator’s session always ends after 12 hours). A password reset link works once and for 30 minutes; an invitation link for 48 hours.',
     'Sign-in records are deleted after 180 days, and the record of sent notifications after 14 days.',
     'An archived student keeps all records. A student deleted by the system administrator can be restored for 30 days.',
     'Deleting a school deletes its visitor portal link, its visits and their history.',
     'A phone’s notification token is deleted at sign-out or when the parent account is deleted. A parent’s e-mail is deleted when the parent removes it or the account is deleted, and confirmation and reset links that were not used expire after 30 minutes.',
     'Deleting a student or a school deletes the absence notices and their attachments, complaints and their conversations, emergency contacts and notes, and answers to trips and activities that belong to it. Cancelling an absence notice before its first day deletes it and its attachment. A parent can change or delete their emergency contacts and notes at any time.',
    ]},
    'Everything else is kept while the school uses Khotwa. [TO FILL: how long each kind of record is kept after a student leaves or graduates, after a school stops using Khotwa, and how long backups are kept]',
   ]},
   {id: 'rights', title: '8. Your rights and how to ask', body: [
    'Under the Personal Data Protection Law you can be told how your data is processed, see it and get a copy, ask for it to be corrected or deleted, and withdraw consent where consent is the basis.',
    {list: [
     'Parents: contact your child’s school first; it manages the child’s records, can correct them in Khotwa and can ask us to delete them. You can also write to us at [TO FILL: privacy contact e-mail or channel]; we will pass your request to the school and help it carry it out. You add, change or remove your e-mail yourself in the parent portal (the “More” menu, then “E-mail”).',
     'Schools: ask us for a copy of all the school’s data, or for its deletion.',
     'School staff (the Student Affairs agent, the school manager and the absence officer): each changes their e-mail and password on the «My account» page where their account has it; anyone whose account does not have it can ask the system administrator.',
     'We answer requests within [TO FILL: response time for requests under the regulations].',
    ]},
    'You may also complain to the Saudi Data and Artificial Intelligence Authority (SDAIA).',
   ]},
   {id: 'security', title: '9. How the data is protected', body: [
    {list: [
     'Passwords are never stored as typed, only as a salted one-way hash (PBKDF2-SHA-256) that cannot be turned back into the password.',
     'Signing in with a name is locked for 15 minutes after 5 wrong attempts within 15 minutes. The system administrator can lift the lock for any account, and a Student Affairs agent for the parents and absence officers of their school.',
     'Anyone who first signs in with a temporary password handed over by the school or the cafeteria is asked to change it before anything else.',
     'The sign-in session is a signed, secure cookie (HttpOnly, Secure) that ends after 12 hours, or after up to 30 days with «Keep me signed in» and in the app; changing a password ends every session.',
     'The connection is encrypted (HTTPS) and every response carries security headers.',
     'Each school’s data is kept apart, each person sees only what their role allows, and every change is logged.',
    ]},
    'No system is perfectly secure. If an incident affects personal data, we will inform the affected schools and the competent authorities as the law requires. [TO FILL: incident notification commitment and time limit]',
   ]},
   {id: 'changes', title: '10. Changes to this policy', body: [
    'We may update this policy when the service or the law changes. The new version will be published here with its date, and schools will be told of any important change before it takes effect.',
   ]},
   {id: 'contact', title: '11. Contact us', body: [
    'For any privacy question or request: [TO FILL: privacy contact e-mail], [TO FILL: company postal address].',
   ]},
  ],
 },
};

// ---- terms of use -------------------------------------------------------------------------------------------------------------------

export const TERMS: Record<LegalLanguage, LegalDocument> = {
 ar: {
  title: 'شروط الاستخدام',
  updated: 'تاريخ السريان: [TO FILL: تاريخ سريان الشروط]. آخر تحديث: [TO FILL: تاريخ آخر تحديث].',
  intro: [
   'تنظّم هذه الشروط استخدام خطوة على الموقع وتطبيقي iPhone وAndroid، من قبل المدارس ومنسوبيها وأولياء الأمور ومنسوبي المقاصف. باستخدامك خطوة فأنت توافق على هذه الشروط وعلى سياسة الخصوصية.',
  ],
  sections: [
   {id: 'provider', title: '1. مقدّم الخدمة', body: [
    'يقدّم خطوة [TO FILL: الاسم النظامي للشركة ورقم السجل التجاري والعنوان] (ونشير إليها بـ«نحن»).',
    '[TO FILL: هل يوجد عقد منفصل مع كل مدرسة، وأيهما يُقدَّم عند التعارض: العقد أم هذه الشروط]',
   ]},
   {id: 'service', title: '2. الخدمة', body: [
    'خطوة نظام لإدارة شؤون الطلاب: الحضور والغياب والتأخر، والحالات ومتابعتها، وطلبات الاستئذان، والإشعارات لأولياء الأمور، والزوار، والرحلات والأنشطة، والتقارير، والمقصف (فسحتي). يسجّل خطوة ما يُدخله المستخدمون ويعرضه؛ والقرارات بشأن الطلاب تبقى للمدرسة.',
   ]},
   {id: 'accounts', title: '3. الحسابات', body: [
    {list: [
     'لا يوجد في خطوة تسجيل عام، ولا يستطيع أحد أن ينشئ حسابًا لنفسه. تُنشأ الحسابات من المدرسة أو من مشغّل النظام فقط، ولهؤلاء وحدهم: منسوبو المدرسة، وأولياء الأمور الذين تسجّلهم المدرسة، ومنسوبو المقصف.',
     'ننشئ المدرسة في النظام، ونرسل دعوة إلى وكيل شؤون الطلاب ومدير المدرسة لتفعيل حسابيهما. وتنشئ المدرسة حسابات أولياء الأمور ومسؤول الغياب. وننشئ حساب مدير المقصف، وينشئ هو أو مشغّل النظام حسابات موظفي المقصف.',
     'من يدخل أول مرة بكلمة مرور مؤقتة سلّمتها له المدرسة أو المقصف يغيّرها قبل أي شيء آخر.',
     'الحساب لشخص واحد. لا تشارك كلمة المرور، واختر كلمة مرور قوية، وأبلغ المدرسة أو أبلغنا فورًا إن ظننت أن غيرك دخل حسابك.',
     'على المدرسة أن توقف حساب من يترك العمل فيها، وأن تحدّث أرقام أولياء الأمور، لأن رقم الجوال هو ما يربط ولي الأمر بأبنائه.',
     'أنت مسؤول عما يتم من حسابك.',
    ]},
   ]},
   {id: 'school', title: '4. مسؤوليات المدرسة', body: [
    {list: [
     'أن يكون لها أساس نظامي لإدخال بيانات طلابها وأولياء أمورهم ومنسوبيها، وأن تحصل على موافقة ولي الأمر حيث يلزم النظام ذلك، وأن تُعلم أولياء الأمور بسياسة الخصوصية.',
     'أن تكون البيانات التي تُدخلها صحيحة وتصححها عند الحاجة.',
     'أن يستخدم منسوبوها خطوة لعمل المدرسة فقط، وأن يطّلع كل منهم على ما يحتاجه عمله.',
     'أن تحفظ بعناية ما تنزّله من تقارير وملفات ونسخ احتياطية، وما ترسله من رسائل من حسابات منسوبيها (مثل واتساب).',
    ]},
   ]},
   {id: 'parents', title: '5. أولياء الأمور', body: [
    {list: [
     'يطّلع ولي الأمر على بيانات أبنائه التي تتيحها المدرسة، ويرسل طلبات الاستئذان، ويقرأ الإشعارات، ويدير محفظة المقصف إن كانت المدرسة تستخدمه.',
     'يجب أن تكون المعلومات في طلبات الاستئذان وإيصالات التحويل صحيحة.',
     'شحن محفظة المقصف يكون للمقصف الذي تحدده المدرسة. [TO FILL: من يستلم المبالغ، وسياسة الاسترداد، والرسوم إن وجدت]',
    ]},
   ]},
   {id: 'use', title: '6. الاستخدام المقبول', body: [
    'لا يجوز:',
    {list: [
     'محاولة الوصول إلى بيانات أو حسابات لا تخصك، أو تجاوز الصلاحيات أو الحماية، أو اختبار ثغرات النظام دون إذن مكتوب منا.',
     'استخدام خطوة لغرض مخالف للأنظمة، أو لإرسال محتوى مسيء أو مضلل، أو لمضايقة أي شخص.',
     'إدخال بيانات تعلم أنها غير صحيحة، أو بيانات لا حاجة لها في عمل المدرسة.',
     'رفع ملفات ضارة، أو تحميل الخدمة بطلبات آلية، أو نسخ بياناتها آليًا.',
     'مشاركة الحساب أو بيعه أو نقله لغيرك.',
    ]},
    'قد نوقف حسابًا يخالف هذه الشروط، ونبلغ المدرسة بذلك.',
   ]},
   {id: 'data', title: '7. ملكية البيانات', body: [
    {list: [
     'بيانات المدرسة ملك للمدرسة. لا نستخدمها إلا لتقديم الخدمة لها، كما توضح سياسة الخصوصية.',
     'تستطيع المدرسة تنزيل نسخة احتياطية من بياناتها في أي وقت، وطلب نسخة كاملة منا.',
     'عند انتهاء استخدام المدرسة لخطوة نسلّمها نسخة من بياناتها عند الطلب، ثم نحذفها خلال [TO FILL: مدة الحذف بعد انتهاء الخدمة].',
     'برنامج خطوة وتصميمه واسمه ملك لـ[TO FILL: الجهة المالكة للبرنامج والعلامة].',
    ]},
   ]},
   {id: 'availability', title: '8. توفر الخدمة', body: [
    'نسعى إلى أن تعمل الخدمة باستمرار، لكن لا نضمن أن تعمل دون انقطاع أو خطأ. قد نوقفها مؤقتًا للصيانة أو التحديث، ونبلغ المدارس مسبقًا متى أمكن. وننصح المدرسة بتنزيل نسخة احتياطية من بياناتها بانتظام. [TO FILL: أي مستوى خدمة أو نسخ احتياطي تلتزم به الشركة]',
   ]},
   {id: 'fees', title: '9. الرسوم', body: [
    '[TO FILL: رسوم الخدمة وطريقة الدفع، أو أن الخدمة مجانية خلال الفترة التجريبية]',
   ]},
   {id: 'liability', title: '10. حدود المسؤولية', body: [
    {list: [
     'تُقدَّم الخدمة كما هي، وفي الحدود التي تسمح بها أنظمة المملكة.',
     'لسنا مسؤولين عن القرارات التي تتخذها المدرسة، ولا عن صحة البيانات التي يُدخلها المستخدمون، ولا عن الرسائل التي يرسلها المنسوبون من حساباتهم الخاصة، ولا عن انقطاع خدمات الجهات الأخرى (مثل الاتصالات أو مزوّد الدفع).',
     'لا تتجاوز مسؤوليتنا تجاه المدرسة [TO FILL: الحد الأعلى للمسؤولية].',
     'لا يحد شيء في هذه الشروط من مسؤوليتنا عما لا يجوز الحد منه نظامًا.',
    ]},
   ]},
   {id: 'end', title: '11. إيقاف الحساب وإنهاء الاستخدام', body: [
    'تستطيع المدرسة إيقاف حسابات منسوبيها وأولياء أمورها في أي وقت، والتوقف عن استخدام خطوة. ونستطيع إيقاف حساب أو مدرسة تخالف هذه الشروط أو تعرّض الخدمة أو بيانات الآخرين للخطر. [TO FILL: مدة الإشعار قبل إنهاء الخدمة لمدرسة]',
   ]},
   {id: 'changes', title: '12. تعديل الشروط', body: [
    'قد نعدّل هذه الشروط. ننشر النسخة الجديدة هنا مع تاريخها، ونبلغ المدارس بأي تعديل جوهري قبل سريانه. واستمرار الاستخدام بعد السريان قبول للتعديل.',
   ]},
   {id: 'law', title: '13. النظام المطبق', body: [
    'تخضع هذه الشروط لأنظمة المملكة العربية السعودية. [TO FILL: تأكيد النظام المطبق، والجهة المختصة بالفصل في النزاعات (المحكمة أو التحكيم)]',
   ]},
   {id: 'contact', title: '14. التواصل', body: [
    'لأي سؤال عن هذه الشروط: [TO FILL: بريد التواصل]، [TO FILL: العنوان البريدي للشركة].',
   ]},
  ],
 },
 en: {
  title: 'Terms of use',
  updated: 'Effective date: [TO FILL: effective date of the terms]. Last updated: [TO FILL: date of last update].',
  intro: [
   'These terms govern the use of Khotwa on the website and in the iPhone and Android apps by schools, their staff, parents and cafeteria staff. By using Khotwa you agree to these terms and to the privacy policy.',
  ],
  sections: [
   {id: 'provider', title: '1. Who provides the service', body: [
    'Khotwa is provided by [TO FILL: company legal name, commercial registration number and address] (“we”).',
    '[TO FILL: whether there is a separate contract with each school, and which one prevails if it conflicts with these terms]',
   ]},
   {id: 'service', title: '2. The service', body: [
    'Khotwa is a student affairs system: attendance, absence and lateness, cases and their follow-up, leave requests, notifications to parents, visitors, trips and activities, reports, and the cafeteria (Fushati). Khotwa records and shows what its users enter; decisions about students remain the school’s.',
   ]},
   {id: 'accounts', title: '3. Accounts', body: [
    {list: [
     'Khotwa has no public sign-up: nobody can create an account for themselves. Accounts are created only by the school or by the system operator, and only for the school’s staff, the parents the school registers, and cafeteria staff.',
     'We set up the school in the system and send an invitation to the Student Affairs agent and the school manager to activate their accounts. The school creates the accounts of parents and of the absence officer. We create the cafeteria manager’s account, and the cafeteria manager or the system operator creates the accounts of cafeteria staff.',
     'Anyone who first signs in with a temporary password handed over by the school or the cafeteria changes it before anything else.',
     'An account is for one person. Do not share the password, choose a strong one, and tell the school or us at once if you think someone else has used your account.',
     'The school must switch off the account of anyone who leaves it, and keep parents’ mobile numbers up to date, because the mobile number is what links a parent to their children.',
     'You are responsible for what is done from your account.',
    ]},
   ]},
   {id: 'school', title: '4. The school’s responsibilities', body: [
    {list: [
     'To have a legal basis for entering the data of its students, parents and staff, to obtain a guardian’s consent where the law requires it, and to tell parents about the privacy policy.',
     'To enter correct data and correct it when needed.',
     'To make sure its staff use Khotwa only for the school’s work, each seeing what their work needs.',
     'To look after the reports, files and backups it downloads, and the messages its staff send from their own accounts (such as WhatsApp).',
    ]},
   ]},
   {id: 'parents', title: '5. Parents', body: [
    {list: [
     'A parent can see the information about their children that the school makes available, send leave requests, read notifications, and manage the cafeteria wallet if the school uses the cafeteria.',
     'Leave requests and transfer receipts must be truthful.',
     'Wallet top-ups go to the cafeteria the school designates. [TO FILL: who receives the money, the refund policy, and any fees]',
    ]},
   ]},
   {id: 'use', title: '6. Acceptable use', body: [
    'You must not:',
    {list: [
     'Try to reach data or accounts that are not yours, get around permissions or protections, or test the system for weaknesses without our written permission.',
     'Use Khotwa for anything unlawful, to send offensive or misleading content, or to harass anyone.',
     'Enter data you know is wrong, or data the school’s work does not need.',
     'Upload harmful files, overload the service with automated requests, or copy its data automatically.',
     'Share, sell or hand over your account to someone else.',
    ]},
    'We may suspend an account that breaks these terms, and will tell the school.',
   ]},
   {id: 'data', title: '7. Who owns the data', body: [
    {list: [
     'The school’s data belongs to the school. We use it only to provide the service to the school, as the privacy policy explains.',
     'The school can download a backup of its data at any time and can ask us for a complete copy.',
     'When a school stops using Khotwa, we give it a copy of its data on request and then delete it within [TO FILL: deletion period after the service ends].',
     'The Khotwa software, its design and its name belong to [TO FILL: owner of the software and the trademark].',
    ]},
   ]},
   {id: 'availability', title: '8. Availability', body: [
    'We aim to keep the service running, but we do not promise that it will always work without interruption or error. We may pause it for maintenance or updates and will tell schools in advance when we can. Schools should download a backup of their data regularly. [TO FILL: any service level or backup commitment the company makes]',
   ]},
   {id: 'fees', title: '9. Fees', body: [
    '[TO FILL: the service fees and how they are paid, or that the service is free during the trial period]',
   ]},
   {id: 'liability', title: '10. Limits of liability', body: [
    {list: [
     'The service is provided as it is, to the extent the laws of the Kingdom allow.',
     'We are not responsible for decisions the school makes, for the accuracy of data users enter, for messages staff send from their own accounts, or for outages of other parties’ services (such as telecoms or the payment provider).',
     'Our liability to a school is limited to [TO FILL: liability cap].',
     'Nothing in these terms limits liability that cannot be limited by law.',
    ]},
   ]},
   {id: 'end', title: '11. Suspension and ending use', body: [
    'A school can switch off its staff and parent accounts and stop using Khotwa at any time. We may suspend an account or a school that breaks these terms or puts the service or other people’s data at risk. [TO FILL: notice period before ending the service for a school]',
   ]},
   {id: 'changes', title: '12. Changes to these terms', body: [
    'We may change these terms. The new version will be published here with its date, and schools will be told of any important change before it takes effect. Continuing to use Khotwa after that accepts the change.',
   ]},
   {id: 'law', title: '13. Governing law', body: [
    'These terms are governed by the laws of the Kingdom of Saudi Arabia. [TO FILL: confirm the governing law and who settles disputes (court or arbitration)]',
   ]},
   {id: 'contact', title: '14. Contact', body: [
    'For any question about these terms: [TO FILL: contact e-mail], [TO FILL: company postal address].',
   ]},
  ],
 },
};

// ---- the page ---------------------------------------------------------------------------------------------------------------------------

export const LEGAL_PATHS = ['/privacy', '/terms'] as const;
export type LegalPath = (typeof LEGAL_PATHS)[number];
export const isLegalPath = (path: string): path is LegalPath => (LEGAL_PATHS as readonly string[]).includes(path);

/** Every [TO FILL: …] placeholder still in a document, in order (scripts/test-legal-pages.mjs and the pull request list them). */
export function placeholders(doc: LegalDocument): string[] {
 const texts = [doc.updated, ...doc.intro, ...doc.sections.flatMap((s) => [s.title, ...s.body.flatMap((b) => (typeof b === 'string' ? [b] : b.list))])];
 return texts.flatMap((t) => t.match(FILL) || []);
}

/** Escapes the text and highlights the placeholders, so nobody can mistake one for a real fact. */
const render = (text: string): string => escapeHtml(text).replace(FILL, (m) => `<mark class="fill">${m}</mark>`);

const LEGAL_CSS = `*{box-sizing:border-box}body{font-family:system-ui,Tahoma,sans-serif;background:#f3f6f8;color:#142c35;margin:0;padding:16px;line-height:1.85}main{background:#fff;box-shadow:0 15px 50px #162e3522;border-radius:18px;padding:28px clamp(18px,4vw,40px);max-width:860px;margin:0 auto}h1{margin:0 0 4px;color:#174f42;font-size:28px}h2{margin:28px 0 8px;color:#174f42;font-size:20px}.brand{color:#52626b;margin:0 0 14px;font-weight:600}.updated{color:#52626b;font-size:14px}ul{padding-inline-start:22px;margin:6px 0 12px}li{margin:4px 0}p{margin:8px 0}a{color:#174f42}a:focus-visible{outline:3px solid #7fbfa8;outline-offset:2px}nav{display:flex;flex-wrap:wrap;gap:8px 18px;justify-content:space-between;align-items:center;margin-bottom:18px;font-size:15px}nav .links{display:flex;flex-wrap:wrap;gap:8px 18px}.draft{background:#fff6e0;border:1px solid #e9cf8f;border-radius:10px;padding:10px 14px;color:#6b4a00}mark.fill{background:#ffe9a8;color:#5a3d00;border-radius:4px;padding:0 3px}footer{margin-top:28px;padding-top:14px;border-top:1px solid #e3eaee;font-size:14px;display:flex;flex-wrap:wrap;gap:8px 18px}@media print{body{background:#fff;padding:0}main{box-shadow:none}nav,footer{display:none}}`;

/** No script, no outside resource: the only things the page loads are its own inline styles. */
export const LEGAL_HEADERS: Readonly<Record<string, string>> = {
 'Content-Type': 'text/html; charset=utf-8',
 'Cache-Control': 'public, max-age=300',
 'X-Content-Type-Options': 'nosniff',
 'Referrer-Policy': 'no-referrer',
 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

/** The HTML of /privacy or /terms in one language. */
export function legalHtml(path: LegalPath, english: boolean): string {
 const lang: LegalLanguage = english ? 'en' : 'ar';
 const doc = (path === '/privacy' ? PRIVACY : TERMS)[lang];
 const other: LegalPath = path === '/privacy' ? '/terms' : '/privacy';
 const t = (ar: string, en: string) => (english ? en : ar);
 const suffix = english ? '?lang=en' : '';
 const otherTitle = (other === '/privacy' ? PRIVACY : TERMS)[lang].title;
 const blocks = (body: Block[]) => body.map((b) => (typeof b === 'string' ? `<p>${render(b)}</p>` : `<ul>${b.list.map((item) => `<li>${render(item)}</li>`).join('')}</ul>`)).join('');
 const toc = `<ul>${doc.sections.map((s) => `<li><a href="#${s.id}">${render(s.title)}</a></li>`).join('')}</ul>`;
 const draft = LEGAL_DRAFT ? `<p class="draft" role="note">${t('مسودة قيد المراجعة: النصوص المظللة بين قوسين تُستكمل قبل اعتماد هذه الصفحة.', 'Draft under review: the highlighted text in brackets will be completed before this page is approved.')}</p>` : '';
 const body = `<nav><a href="/">${t('العودة إلى خطوة', 'Back to Khotwa')}</a><span class="links"><a href="${path}${english ? '' : '?lang=en'}" hreflang="${english ? 'ar' : 'en'}" lang="${english ? 'ar' : 'en'}">${english ? 'العربية' : 'English'}</a></span></nav>`
  + `<p class="brand">خطوة • Khotwa</p><h1>${escapeHtml(doc.title)}</h1><p class="updated">${render(doc.updated)}</p>${draft}`
  + doc.intro.map((p) => `<p>${render(p)}</p>`).join('')
  + `<h2>${t('المحتويات', 'Contents')}</h2>${toc}`
  + doc.sections.map((s) => `<section id="${s.id}"><h2>${render(s.title)}</h2>${blocks(s.body)}</section>`).join('')
  + `<footer><a href="${other}${suffix}">${escapeHtml(otherTitle)}</a><a href="/login${suffix}">${t('تسجيل الدخول', 'Sign in')}</a></footer>`;
 return `<!doctype html><html lang="${lang}" dir="${english ? 'ltr' : 'rtl'}"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${escapeHtml(t('خطوة | ', 'Khotwa | ') + doc.title)}</title><style>${LEGAL_CSS}</style></head><body><main>${body}</main></body></html>`;
}

/** The answer to a request for /privacy or /terms: the page for GET and HEAD (Arabic, or English with ?lang=en), 405 for anything else. */
export function legalResponse(request: Request, path: LegalPath): Response {
 if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method Not Allowed', {status: 405, headers: {Allow: 'GET, HEAD', 'Cache-Control': 'no-store'}});
 const english = new URL(request.url).searchParams.get('lang') === 'en';
 return new Response(request.method === 'HEAD' ? null : legalHtml(path, english), {status: 200, headers: {...LEGAL_HEADERS, 'Content-Language': english ? 'en' : 'ar'}});
}

/** The two links the sign-in pages show at the bottom. */
export function legalLinks(english: boolean): string {
 const suffix = english ? '?lang=en' : '';
 return `<p class="legal"><a href="/privacy${suffix}">${english ? 'Privacy policy' : 'سياسة الخصوصية'}</a> · <a href="/terms${suffix}">${english ? 'Terms of use' : 'شروط الاستخدام'}</a></p>`;
}
