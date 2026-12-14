package com.riadah.khotwa.features.staff

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.DirectionsWalk
import androidx.compose.material.icons.rounded.Alarm
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.MedicalServices
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.Timer
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.ui.graphics.vector.ImageVector
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.ui.Tone
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

/** The answers of a case form, by box key (the stored value of a choice is always the Arabic word). */
typealias CaseValues = Map<String, String>

/** What kind of box a case field is. */
sealed class CaseFieldKind {
    object Text : CaseFieldKind()
    object Time : CaseFieldKind()
    data class Choice(val options: List<String>) : CaseFieldKind()
}

/** One box of a case form. `visible` hides it until another answer asks for it (for example «other: please explain»). */
class CaseField(
    val key: String,
    val ar: String,
    val en: String,
    val kind: CaseFieldKind,
    val required: Boolean = true,
    val visible: (CaseValues) -> Boolean = { true },
) {
    val id: String get() = key
}

/** The nine kinds of case and what each one asks (lib/case-fields.ts is the source; scripts/test-ios-app.mjs compares every list). */
object CaseKinds {
    val types: List<String> = listOf(
        "التأخر الصباحي", "الاستئذان", "المخالفات السلوكية", "السلوك الإيجابي", "الملاحظات", "التواصل مع ولي الأمر", "زيارة ولي الأمر",
        "التأخر عن دخول الحصة", "الوقائع والإسعافات",
    )
    val typesEnglish: List<String> = listOf(
        "Morning lateness", "Early leave", "Behaviour violations", "Positive behaviour", "Notes", "Parent contact", "Parent visit",
        "Late to a lesson", "Incidents and first aid",
    )

    val morningLate: String = types[0]
    val earlyLeave: String = types[1]
    val violation: String = types[2]
    val visit: String = types[6]
    val lessonLate: String = types[7]
    val incident: String = types[8]

    val lessons: List<String> = listOf("الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة", "السابعة")
    val leaveReasons: List<String> = listOf("مريض", "موعد", "ظرف خاص", "أخرى")
    val lateReasons: List<String> = listOf("التأخر في الاستيقاظ", "ازدحام الطريق", "تأخر وسيلة النقل", "ظرف أسري", "عارض صحي", "أخرى")
    val relationships: List<String> = listOf("الأب", "الأم", "الأخ", "الأخت", "الجد", "الجدة", "العم", "الخال", "أخرى")
    val violations: List<String> = listOf(
        "مشاجرة أو اعتداء على زميل", "التلفظ بألفاظ غير لائقة", "إزعاج الحصة أو تعطيل الدرس", "عدم الالتزام بتعليمات المعلم", "العبث بممتلكات المدرسة",
        "العبث بممتلكات الزملاء", "الخروج من الفصل دون إذن", "التنمر أو الإساءة إلى زميل", "الغش في مهمة أو اختبار", "عدم الالتزام بالزي الرسمي السعودي", "أخرى",
    )
    val behaviorActions: List<String> = listOf(
        "تنبيه شفهي", "توجيه وإرشاد", "التواصل مع ولي الأمر", "إحالة إلى الموجه الطلابي", "مقابلة وكيل شؤون الطلاب", "توقيع تعهد", "أخرى",
    )
    val incidentKinds: List<String> = listOf("سقوط", "إصابة", "عارض صحي", "أخرى")
    val incidentContact: List<String> = listOf("لم يوثق بعد", "تم التواصل", "تعذر التواصل")
    val incidentAmbulance: List<String> = listOf("لم يوثق بعد", "تم الاستدعاء", "لم يُستدعَ")
    val incidentTransfer: List<String> = listOf("لم يوثق بعد", "نقل للمستشفى", "تسليم لولي الأمر", "بقي في المدرسة")
    const val defaultSchoolStart: String = "07:15"

    /** English words for the choice lists (the stored value is always the Arabic one). */
    val english: Map<String, String> = mapOf(
        "الأولى" to "First", "الثانية" to "Second", "الثالثة" to "Third", "الرابعة" to "Fourth", "الخامسة" to "Fifth", "السادسة" to "Sixth",
        "السابعة" to "Seventh",
        "مريض" to "Sick", "موعد" to "Appointment", "ظرف خاص" to "Private matter", "أخرى" to "Other",
        "التأخر في الاستيقاظ" to "Woke up late", "ازدحام الطريق" to "Traffic", "تأخر وسيلة النقل" to "Transport was late", "ظرف أسري" to "Family matter",
        "عارض صحي" to "Health issue",
        "الأب" to "Father", "الأم" to "Mother", "الأخ" to "Brother", "الأخت" to "Sister", "الجد" to "Grandfather", "الجدة" to "Grandmother",
        "العم" to "Paternal uncle", "الخال" to "Maternal uncle",
        "مشاجرة أو اعتداء على زميل" to "Fight or assault on a classmate", "التلفظ بألفاظ غير لائقة" to "Bad language",
        "إزعاج الحصة أو تعطيل الدرس" to "Disrupting the lesson",
        "عدم الالتزام بتعليمات المعلم" to "Not following the teacher's instructions", "العبث بممتلكات المدرسة" to "Damaging school property",
        "العبث بممتلكات الزملاء" to "Damaging classmates' property",
        "الخروج من الفصل دون إذن" to "Leaving class without permission", "التنمر أو الإساءة إلى زميل" to "Bullying a classmate",
        "الغش في مهمة أو اختبار" to "Cheating",
        "عدم الالتزام بالزي الرسمي السعودي" to "Not wearing the school uniform",
        "تنبيه شفهي" to "Verbal warning", "توجيه وإرشاد" to "Guidance and counselling", "التواصل مع ولي الأمر" to "Contact the parent",
        "إحالة إلى الموجه الطلابي" to "Referred to the student counsellor",
        "مقابلة وكيل شؤون الطلاب" to "Meeting with Student Affairs", "توقيع تعهد" to "Signed a pledge",
        "سقوط" to "Fall", "إصابة" to "Injury",
        "لم يوثق بعد" to "Not recorded yet", "تم التواصل" to "Contacted", "تعذر التواصل" to "Could not reach", "تم الاستدعاء" to "Called",
        "لم يُستدعَ" to "Not called",
        "نقل للمستشفى" to "Taken to hospital", "تسليم لولي الأمر" to "Handed to the parent", "بقي في المدرسة" to "Stayed at school",
    )

    fun word(value: String, english: Boolean): String = if (english) (this.english[value] ?: value) else value

    fun word(value: String, lang: LanguageStore): String = word(value, english = !lang.language.isArabic)

    fun typeName(type: String, lang: LanguageStore): String {
        if (lang.language.isArabic) return type
        val index = types.indexOf(type)
        return if (index < 0) type else typesEnglish[index]
    }

    fun icon(type: String): ImageVector = when (types.indexOf(type)) {
        0 -> Icons.Rounded.Alarm
        1 -> Icons.AutoMirrored.Rounded.DirectionsWalk
        2 -> Icons.Rounded.Warning
        3 -> Icons.Rounded.Star
        4 -> Icons.Rounded.Edit
        5 -> Icons.Rounded.Phone
        6 -> Icons.Rounded.Groups
        7 -> Icons.Rounded.Timer
        8 -> Icons.Rounded.MedicalServices
        else -> Icons.Rounded.Description
    }

    fun tone(type: String): Tone = when (types.indexOf(type)) {
        0, 7 -> Tone.AMBER
        1, 6 -> Tone.BLUE
        2 -> Tone.RED
        3 -> Tone.GREEN
        8 -> Tone.VIOLET
        else -> Tone.SLATE
    }

    // MARK: What each kind asks

    private fun time(key: String, ar: String, en: String, required: Boolean = true, visible: (CaseValues) -> Boolean = { true }): CaseField =
        CaseField(key, ar, en, CaseFieldKind.Time, required, visible)

    private fun text(key: String, ar: String, en: String, required: Boolean = true, visible: (CaseValues) -> Boolean = { true }): CaseField =
        CaseField(key, ar, en, CaseFieldKind.Text, required, visible)

    private fun choice(key: String, ar: String, en: String, options: List<String>, required: Boolean = true): CaseField =
        CaseField(key, ar, en, CaseFieldKind.Choice(options), required)

    private fun isOther(key: String): (CaseValues) -> Boolean = { it[key] == "أخرى" }

    /** The boxes of one kind of case, in the order the website asks them (`fields(for:)` on iOS). */
    fun fields(type: String): List<CaseField> = when (type) {
        morningLate -> listOf(
            choice("reason", "سبب التأخر", "Reason", lateReasons),
            time("arrivalTime", "وقت الوصول", "Arrival time"),
            time("schoolStartTime", "بداية الحصة الأولى", "First lesson starts", required = false),
            text("customReason", "وضّح السبب الآخر", "Explain the other reason", visible = isOther("reason")),
        )
        earlyLeave -> listOf(
            choice("reason", "سبب الاستئذان", "Reason", leaveReasons),
            text("customReason", "وضّح السبب الآخر", "Explain the other reason", visible = isOther("reason")),
            time("exitTime", "وقت الخروج", "Time of leaving"),
            text("recipientName", "اسم المستلم", "Name of the person collecting"),
            choice("relationship", "صلة القرابة", "Relationship", relationships),
            text("customRelationship", "وضّح صلة القرابة", "Explain the relationship", visible = isOther("relationship")),
        )
        violation -> listOf(
            choice("violation", "المخالفة", "Violation", violations),
            text("customViolation", "وضّح المخالفة الأخرى", "Explain the other violation", visible = isOther("violation")),
            choice("actionChoice", "نوع الإجراء", "Action taken", behaviorActions),
        )
        visit -> listOf(
            text("visitorName", "ولي الأمر الزائر", "Visiting parent"),
            text("visitReason", "سبب الزيارة", "Reason for the visit"),
            text("meetingWith", "تمت مقابلة", "Met with"),
            time("visitTime", "وقت الزيارة", "Time of the visit"),
        )
        lessonLate -> listOf(
            choice("lesson", "الحصة", "Lesson", lessons),
            text("reason", "سبب التأخر", "Reason for being late"),
            text("teacherName", "اسم المعلم", "Teacher's name"),
            time("lateTime", "وقت التأخر", "Time late"),
            time("entryTime", "وقت إذن الدخول", "Time of entry permission"),
        )
        incident -> listOf(
            choice("incidentKind", "نوع الواقعة", "Kind of incident", incidentKinds),
            text("incidentLocation", "مكان الواقعة", "Where it happened"),
            choice("parentContact", "التواصل مع ولي الأمر", "Contact with the parent", incidentContact, required = false),
            time("parentContactTime", "وقت التواصل", "Time of contact", required = false, visible = { it["parentContact"] == "تم التواصل" }),
            choice("ambulanceStatus", "استدعاء الهلال الأحمر", "Ambulance", incidentAmbulance, required = false),
            time("ambulanceTime", "وقت الاستدعاء", "Time called", required = false, visible = { it["ambulanceStatus"] == "تم الاستدعاء" }),
            choice("transferStatus", "نقل الطالب أو تسليمه", "Transfer or handover", incidentTransfer, required = false),
            text("hospitalName", "المستشفى", "Hospital", required = false, visible = { it["transferStatus"] == "نقل للمستشفى" }),
            text("witnesses", "الشهود أو الحاضرون", "Witnesses", required = false),
        )
        else -> emptyList()
    }

    private val timePattern = Regex("^([01][0-9]|2[0-3]):[0-5][0-9]$")

    fun isTime(value: String): Boolean = timePattern.matches(value)

    /** Only the answers a visible box asks for are sent (a hidden «explain» box leaves nothing behind). */
    fun cleaned(type: String, values: CaseValues): CaseValues {
        val out = LinkedHashMap<String, String>()
        for (field in fields(type)) {
            if (!field.visible(values)) continue
            val value = (values[field.key] ?: "").trim()
            if (value.isNotEmpty()) out[field.key] = value
        }
        return out
    }

    /** What is missing or wrong, in words, or null when the form can be sent (the same rules as lib/case-fields.ts `caseExtraError`). */
    fun problem(type: String, values: CaseValues, lang: LanguageStore): String? {
        val data = cleaned(type, values)
        for (field in fields(type)) {
            if (!field.visible(values)) continue
            val value = data[field.key] ?: ""
            val name = if (lang.language.isArabic) field.ar else field.en
            if (field.required && value.isEmpty()) return lang.t("أكمل: ", "Fill in: ") + name
            val kind = field.kind
            if (kind is CaseFieldKind.Time && value.isNotEmpty() && !isTime(value)) return lang.t("الوقت غير صحيح: ", "Not a valid time: ") + name
            if (kind is CaseFieldKind.Choice && value.isNotEmpty() && !kind.options.contains(value)) {
                return lang.t("اختر من القائمة: ", "Choose from the list: ") + name
            }
        }
        if (type == lessonLate) {
            val late = data["lateTime"]
            val entry = data["entryTime"]
            if (late != null && entry != null && entry < late) {
                return lang.t("وقت إذن الدخول لا يسبق وقت التأخر", "The entry time cannot be before the time late")
            }
        }
        return null
    }

    private val customOf: Map<String, String> = mapOf("reason" to "customReason", "relationship" to "customRelationship", "violation" to "customViolation")

    /** The type-specific lines of a saved case, as the website shows them (label, value). */
    fun rows(type: String, values: CaseValues, english: Boolean): List<Pair<String, String>> {
        val out = ArrayList<Pair<String, String>>()
        val customKeys = customOf.values.toSet()
        for (field in fields(type)) {
            if (customKeys.contains(field.key)) continue
            val value = values[field.key]
            if (value.isNullOrEmpty()) continue
            val label = if (english) field.en else field.ar
            // «Other» is replaced by what was written beside it.
            val customKey = customOf[field.key]
            val own = customKey?.let { values[it] }
            if (value == "أخرى" && !own.isNullOrEmpty()) {
                out.add(label to own)
                continue
            }
            val shown = if (field.kind is CaseFieldKind.Choice) word(value, english) else value
            out.add(label to shown)
        }
        val minutes = values["durationMinutes"]
        if (type == morningLate && !minutes.isNullOrEmpty() && !(values["schoolStartTime"] ?: "").isEmpty()) {
            out.add((if (english) "Minutes late" else "مدة التأخر بالدقائق") to minutes)
        }
        return out
    }

    fun rows(type: String, values: CaseValues, lang: LanguageStore): List<Pair<String, String>> = rows(type, values, english = !lang.language.isArabic)

    /** «label: value • label: value», in Arabic: what the website writes as the details of a case that has no free text. */
    fun summary(type: String, values: CaseValues): String =
        rows(type, values, english = false).joinToString(" • ") { it.first + ": " + it.second }

    /** Kinds whose details come from their own fields (the form has no free-text box for them). */
    fun detailsFromFields(type: String): Boolean = listOf(morningLate, earlyLeave, visit, lessonLate).contains(type)

    /** The action written in the box by default for a new case of this kind (the website's wording). */
    fun defaultAction(type: String): String = when (type) {
        morningLate -> "تسجيل التأخر والسماح للطالب بالدخول إلى الفصل"
        lessonLate -> "تسجيل التأخر والسماح للطالب بدخول الحصة"
        earlyLeave -> "اعتماد الاستئذان وتسليم الطالب للمستلم المذكور"
        else -> ""
    }

    /** The saved JSON text of a case's extra fields, as plain strings (numbers and unknown keys are kept as text). */
    fun values(fromJSON: String?): CaseValues {
        val text = fromJSON ?: return emptyMap()
        val element = try {
            Json.parseToJsonElement(text)
        } catch (error: Exception) {
            return emptyMap()
        }
        val obj = element as? JsonObject ?: return emptyMap()
        val out = LinkedHashMap<String, String>()
        for ((key, value) in obj) {
            if (value !is JsonPrimitive || value is JsonNull) continue
            if (value.isString) {
                out[key] = value.content
            } else {
                // A number as JSONSerialization reads it (NSNumber.stringValue); true and false read as 1 and 0.
                val flag = value.booleanOrNull
                out[key] = when (flag) {
                    true -> "1"
                    false -> "0"
                    null -> numberText(value.content)
                }
            }
        }
        return out
    }

    /** «5.0» → «5», as NSNumber writes a whole number. */
    private fun numberText(raw: String): String {
        val number = raw.toDoubleOrNull() ?: return raw
        if (raw.contains('.') || raw.contains('e') || raw.contains('E')) {
            if (number == Math.floor(number) && !number.isInfinite() && Math.abs(number) < 1e15) return number.toLong().toString()
            return number.toString()
        }
        return raw
    }
}
