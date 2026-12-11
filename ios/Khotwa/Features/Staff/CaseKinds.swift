import Foundation

typealias CaseValues = [String: String]

enum CaseFieldKind {
    case text
    case time
    case choice([String])
}

/// One box of a case form. `visible` hides it until another answer asks for it (for example «other: please explain»).
struct CaseField: Identifiable {
    let key: String
    let ar: String
    let en: String
    let kind: CaseFieldKind
    var required = true
    var visible: (CaseValues) -> Bool = { _ in true }

    var id: String { key }
}

/// The nine kinds of case and what each one asks (lib/case-fields.ts is the source; scripts/test-ios-app.mjs compares every list).
enum CaseKinds {
    static let types = ["التأخر الصباحي", "الاستئذان", "المخالفات السلوكية", "السلوك الإيجابي", "الملاحظات", "التواصل مع ولي الأمر", "زيارة ولي الأمر", "التأخر عن دخول الحصة", "الوقائع والإسعافات"]
    static let typesEnglish = ["Morning lateness", "Early leave", "Behaviour violations", "Positive behaviour", "Notes", "Parent contact", "Parent visit", "Late to a lesson", "Incidents and first aid"]

    static let morningLate = types[0]
    static let earlyLeave = types[1]
    static let violation = types[2]
    static let visit = types[6]
    static let lessonLate = types[7]
    static let incident = types[8]

    static let lessons = ["الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة", "السابعة"]
    static let leaveReasons = ["مريض", "موعد", "ظرف خاص", "أخرى"]
    static let lateReasons = ["التأخر في الاستيقاظ", "ازدحام الطريق", "تأخر وسيلة النقل", "ظرف أسري", "عارض صحي", "أخرى"]
    static let relationships = ["الأب", "الأم", "الأخ", "الأخت", "الجد", "الجدة", "العم", "الخال", "أخرى"]
    static let violations = [
        "مشاجرة أو اعتداء على زميل", "التلفظ بألفاظ غير لائقة", "إزعاج الحصة أو تعطيل الدرس", "عدم الالتزام بتعليمات المعلم", "العبث بممتلكات المدرسة",
        "العبث بممتلكات الزملاء", "الخروج من الفصل دون إذن", "التنمر أو الإساءة إلى زميل", "الغش في مهمة أو اختبار", "عدم الالتزام بالزي الرسمي السعودي", "أخرى",
    ]
    static let behaviorActions = ["تنبيه شفهي", "توجيه وإرشاد", "التواصل مع ولي الأمر", "إحالة إلى الموجه الطلابي", "مقابلة وكيل شؤون الطلاب", "توقيع تعهد", "أخرى"]
    static let incidentKinds = ["سقوط", "إصابة", "عارض صحي", "أخرى"]
    static let incidentContact = ["لم يوثق بعد", "تم التواصل", "تعذر التواصل"]
    static let incidentAmbulance = ["لم يوثق بعد", "تم الاستدعاء", "لم يُستدعَ"]
    static let incidentTransfer = ["لم يوثق بعد", "نقل للمستشفى", "تسليم لولي الأمر", "بقي في المدرسة"]
    static let defaultSchoolStart = "07:15"

    /// English words for the choice lists (the stored value is always the Arabic one).
    static let english: [String: String] = [
        "الأولى": "First", "الثانية": "Second", "الثالثة": "Third", "الرابعة": "Fourth", "الخامسة": "Fifth", "السادسة": "Sixth", "السابعة": "Seventh",
        "مريض": "Sick", "موعد": "Appointment", "ظرف خاص": "Private matter", "أخرى": "Other",
        "التأخر في الاستيقاظ": "Woke up late", "ازدحام الطريق": "Traffic", "تأخر وسيلة النقل": "Transport was late", "ظرف أسري": "Family matter", "عارض صحي": "Health issue",
        "الأب": "Father", "الأم": "Mother", "الأخ": "Brother", "الأخت": "Sister", "الجد": "Grandfather", "الجدة": "Grandmother", "العم": "Paternal uncle", "الخال": "Maternal uncle",
        "مشاجرة أو اعتداء على زميل": "Fight or assault on a classmate", "التلفظ بألفاظ غير لائقة": "Bad language", "إزعاج الحصة أو تعطيل الدرس": "Disrupting the lesson",
        "عدم الالتزام بتعليمات المعلم": "Not following the teacher's instructions", "العبث بممتلكات المدرسة": "Damaging school property", "العبث بممتلكات الزملاء": "Damaging classmates' property",
        "الخروج من الفصل دون إذن": "Leaving class without permission", "التنمر أو الإساءة إلى زميل": "Bullying a classmate", "الغش في مهمة أو اختبار": "Cheating",
        "عدم الالتزام بالزي الرسمي السعودي": "Not wearing the school uniform",
        "تنبيه شفهي": "Verbal warning", "توجيه وإرشاد": "Guidance and counselling", "التواصل مع ولي الأمر": "Contact the parent", "إحالة إلى الموجه الطلابي": "Referred to the student counsellor",
        "مقابلة وكيل شؤون الطلاب": "Meeting with Student Affairs", "توقيع تعهد": "Signed a pledge",
        "سقوط": "Fall", "إصابة": "Injury",
        "لم يوثق بعد": "Not recorded yet", "تم التواصل": "Contacted", "تعذر التواصل": "Could not reach", "تم الاستدعاء": "Called", "لم يُستدعَ": "Not called",
        "نقل للمستشفى": "Taken to hospital", "تسليم لولي الأمر": "Handed to the parent", "بقي في المدرسة": "Stayed at school",
    ]

    static func word(_ value: String, english asEnglish: Bool) -> String {
        asEnglish ? (english[value] ?? value) : value
    }

    static func word(_ value: String, _ lang: LanguageStore) -> String {
        word(value, english: !lang.language.isArabic)
    }

    static func typeName(_ type: String, _ lang: LanguageStore) -> String {
        guard !lang.language.isArabic, let index = types.firstIndex(of: type) else { return type }
        return typesEnglish[index]
    }

    static func icon(_ type: String) -> String {
        switch types.firstIndex(of: type) ?? -1 {
        case 0: return "alarm.fill"
        case 1: return "figure.walk.departure"
        case 2: return "exclamationmark.triangle.fill"
        case 3: return "star.fill"
        case 4: return "note.text"
        case 5: return "phone.bubble.fill"
        case 6: return "person.2.fill"
        case 7: return "clock.badge.exclamationmark.fill"
        case 8: return "cross.case.fill"
        default: return "doc.text.fill"
        }
    }

    static func tone(_ type: String) -> Tone {
        switch types.firstIndex(of: type) ?? -1 {
        case 0, 7: return .amber
        case 1, 6: return .blue
        case 2: return .red
        case 3: return .green
        case 8: return .violet
        default: return .slate
        }
    }

    // MARK: What each kind asks

    private static func time(_ key: String, _ ar: String, _ en: String, required: Bool = true, visible: @escaping (CaseValues) -> Bool = { _ in true }) -> CaseField {
        CaseField(key: key, ar: ar, en: en, kind: .time, required: required, visible: visible)
    }

    private static func text(_ key: String, _ ar: String, _ en: String, required: Bool = true, visible: @escaping (CaseValues) -> Bool = { _ in true }) -> CaseField {
        CaseField(key: key, ar: ar, en: en, kind: .text, required: required, visible: visible)
    }

    private static func choice(_ key: String, _ ar: String, _ en: String, _ options: [String], required: Bool = true) -> CaseField {
        CaseField(key: key, ar: ar, en: en, kind: .choice(options), required: required)
    }

    private static func isOther(_ key: String) -> (CaseValues) -> Bool {
        { $0[key] == "أخرى" }
    }

    /// The boxes of one kind of case, in the order the website asks them.
    static func fields(for type: String) -> [CaseField] {
        switch type {
        case morningLate:
            return [
                choice("reason", "سبب التأخر", "Reason", lateReasons),
                time("arrivalTime", "وقت الوصول", "Arrival time"),
                time("schoolStartTime", "بداية الحصة الأولى", "First lesson starts", required: false),
                text("customReason", "وضّح السبب الآخر", "Explain the other reason", visible: isOther("reason")),
            ]
        case earlyLeave:
            return [
                choice("reason", "سبب الاستئذان", "Reason", leaveReasons),
                text("customReason", "وضّح السبب الآخر", "Explain the other reason", visible: isOther("reason")),
                time("exitTime", "وقت الخروج", "Time of leaving"),
                text("recipientName", "اسم المستلم", "Name of the person collecting"),
                choice("relationship", "صلة القرابة", "Relationship", relationships),
                text("customRelationship", "وضّح صلة القرابة", "Explain the relationship", visible: isOther("relationship")),
            ]
        case violation:
            return [
                choice("violation", "المخالفة", "Violation", violations),
                text("customViolation", "وضّح المخالفة الأخرى", "Explain the other violation", visible: isOther("violation")),
                choice("actionChoice", "نوع الإجراء", "Action taken", behaviorActions),
            ]
        case visit:
            return [
                text("visitorName", "ولي الأمر الزائر", "Visiting parent"),
                text("visitReason", "سبب الزيارة", "Reason for the visit"),
                text("meetingWith", "تمت مقابلة", "Met with"),
                time("visitTime", "وقت الزيارة", "Time of the visit"),
            ]
        case lessonLate:
            return [
                choice("lesson", "الحصة", "Lesson", lessons),
                text("reason", "سبب التأخر", "Reason for being late"),
                text("teacherName", "اسم المعلم", "Teacher's name"),
                time("lateTime", "وقت التأخر", "Time late"),
                time("entryTime", "وقت إذن الدخول", "Time of entry permission"),
            ]
        case incident:
            return [
                choice("incidentKind", "نوع الواقعة", "Kind of incident", incidentKinds),
                text("incidentLocation", "مكان الواقعة", "Where it happened"),
                choice("parentContact", "التواصل مع ولي الأمر", "Contact with the parent", incidentContact, required: false),
                time("parentContactTime", "وقت التواصل", "Time of contact", required: false, visible: { $0["parentContact"] == "تم التواصل" }),
                choice("ambulanceStatus", "استدعاء الهلال الأحمر", "Ambulance", incidentAmbulance, required: false),
                time("ambulanceTime", "وقت الاستدعاء", "Time called", required: false, visible: { $0["ambulanceStatus"] == "تم الاستدعاء" }),
                choice("transferStatus", "نقل الطالب أو تسليمه", "Transfer or handover", incidentTransfer, required: false),
                text("hospitalName", "المستشفى", "Hospital", required: false, visible: { $0["transferStatus"] == "نقل للمستشفى" }),
                text("witnesses", "الشهود أو الحاضرون", "Witnesses", required: false),
            ]
        default:
            return []
        }
    }

    static func isTime(_ value: String) -> Bool {
        value.range(of: "^([01][0-9]|2[0-3]):[0-5][0-9]$", options: .regularExpression) != nil
    }

    /// Only the answers a visible box asks for are sent (a hidden «explain» box leaves nothing behind).
    static func cleaned(_ type: String, _ values: CaseValues) -> CaseValues {
        var out: CaseValues = [:]
        for field in fields(for: type) where field.visible(values) {
            let value = (values[field.key] ?? "").trimmed
            if !value.isEmpty { out[field.key] = value }
        }
        return out
    }

    /// What is missing or wrong, in words, or nil when the form can be sent (the same rules as lib/case-fields.ts `caseExtraError`).
    static func problem(_ type: String, _ values: CaseValues, _ lang: LanguageStore) -> String? {
        let data = cleaned(type, values)
        for field in fields(for: type) where field.visible(values) {
            let value = data[field.key] ?? ""
            if field.required && value.isEmpty { return lang.t("أكمل: ", "Fill in: ") + (lang.language.isArabic ? field.ar : field.en) }
            if case .time = field.kind, !value.isEmpty, !isTime(value) { return lang.t("الوقت غير صحيح: ", "Not a valid time: ") + (lang.language.isArabic ? field.ar : field.en) }
            if case .choice(let options) = field.kind, !value.isEmpty, !options.contains(value) { return lang.t("اختر من القائمة: ", "Choose from the list: ") + (lang.language.isArabic ? field.ar : field.en) }
        }
        if type == lessonLate, let late = data["lateTime"], let entry = data["entryTime"], entry < late {
            return lang.t("وقت إذن الدخول لا يسبق وقت التأخر", "The entry time cannot be before the time late")
        }
        return nil
    }

    private static let customOf = ["reason": "customReason", "relationship": "customRelationship", "violation": "customViolation"]

    /// The type-specific lines of a saved case, as the website shows them (label, value).
    static func rows(_ type: String, _ values: CaseValues, english asEnglish: Bool) -> [(String, String)] {
        var out: [(String, String)] = []
        let customKeys = Set(customOf.values)
        for field in fields(for: type) {
            if customKeys.contains(field.key) { continue }
            guard let value = values[field.key], !value.isEmpty else { continue }
            let label = asEnglish ? field.en : field.ar
            // «Other» is replaced by what was written beside it.
            if value == "أخرى", let customKey = customOf[field.key], let own = values[customKey], !own.isEmpty {
                out.append((label, own))
                continue
            }
            var shown = value
            if case .choice = field.kind { shown = word(value, english: asEnglish) }
            out.append((label, shown))
        }
        if type == morningLate, let minutes = values["durationMinutes"], !minutes.isEmpty, !(values["schoolStartTime"] ?? "").isEmpty {
            out.append((asEnglish ? "Minutes late" : "مدة التأخر بالدقائق", minutes))
        }
        return out
    }

    static func rows(_ type: String, _ values: CaseValues, _ lang: LanguageStore) -> [(String, String)] {
        rows(type, values, english: !lang.language.isArabic)
    }

    /// «label: value • label: value», in Arabic: what the website writes as the details of a case that has no free text.
    static func summary(_ type: String, _ values: CaseValues) -> String {
        rows(type, values, english: false).map { $0.0 + ": " + $0.1 }.joined(separator: " • ")
    }

    /// Kinds whose details come from their own fields (the form has no free-text box for them).
    static func detailsFromFields(_ type: String) -> Bool {
        [morningLate, earlyLeave, visit, lessonLate].contains(type)
    }

    /// The action written in the box by default for a new case of this kind (the website's wording).
    static func defaultAction(_ type: String) -> String {
        switch type {
        case morningLate: return "تسجيل التأخر والسماح للطالب بالدخول إلى الفصل"
        case lessonLate: return "تسجيل التأخر والسماح للطالب بدخول الحصة"
        case earlyLeave: return "اعتماد الاستئذان وتسليم الطالب للمستلم المذكور"
        default: return ""
        }
    }

    /// The saved JSON text of a case's extra fields, as plain strings (numbers and unknown keys are kept as text).
    static func values(fromJSON text: String?) -> CaseValues {
        guard let data = (text ?? "").data(using: .utf8), let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        var out: CaseValues = [:]
        for (key, value) in object {
            if let string = value as? String { out[key] = string } else if let number = value as? NSNumber { out[key] = number.stringValue }
        }
        return out
    }
}
