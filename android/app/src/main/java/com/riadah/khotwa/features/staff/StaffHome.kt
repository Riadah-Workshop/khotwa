package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Article
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.Undo
import androidx.compose.material.icons.outlined.Archive
import androidx.compose.material.icons.rounded.AddCircle
import androidx.compose.material.icons.rounded.Archive
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Checklist
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Inbox
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material.icons.rounded.PersonSearch
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.Account
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.core.StaffAttendance
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.features.inbox.InboxStore
import com.riadah.khotwa.ui.AttendanceStyle
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ConfirmDialog
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.FollowStyle
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.ListScaffold
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.LocalNavigator
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.SectionHeader
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.StatTile
import com.riadah.khotwa.ui.TabItem
import com.riadah.khotwa.ui.TabsScaffold
import com.riadah.khotwa.ui.TileRow
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch

/**
 * The signed-in person's name, «recorded by» on the case screens a student page opens (the `recorder` the iOS screens pass down).
 * Set by [StaffHome]; read where a screen in the attendance part opens [StudentDetailView].
 */
val LocalStaffRecorder = staticCompositionLocalOf { "" }

/** The Student Affairs Agent's app: «اليوم» (today's attendance), «الحالات» (cases), «الطلاب» (find a student), the account. */
@Composable
fun StaffHome(account: Account) {
    val lang = LocalLang.current
    val store = remember { StaffStore() }
    val leave = remember { LeaveReviewStore() }
    val notices = remember { NoticeStore() }
    val inbox = remember { InboxStore() }
    val movements = remember { MovementsStore() }
    val reports = remember { ReportStore() }
    val trips = remember { TripStore() }

    val accountNote = lang.t(
        "تسجيل الحالات والحصر ومتابعة الغياب المتكرر والاستئذان وإشعار أولياء الأمور من التطبيق. القبول والنقل وتقارير الحضور والغياب والتسجيل الجماعي وموافقات الرحلات ضمن «المزيد». رسائل أولياء الأمور والزيارات ما زالت من موقع خطوة.",
        "Record cases and attendance, follow up repeated absence, answer leave requests and notify parents from the app, and find admissions and transfers, the attendance reports, group case entry and trip consents under More. Messages from parents and visitors are still on the Khotwa website.",
    )

    LaunchedEffect(Unit) {
        store.load()
        leave.loadCount()
        inbox.refreshCount()
    }

    CompositionLocalProvider(LocalStaffRecorder provides account.name) {
        TabsScaffold(
            tabs = listOf(
                TabItem("today", lang.t("اليوم", "Today"), Icons.Rounded.WbSunny) {
                    TodayScreen(store = store, account = account)
                },
                TabItem("attendance", lang.t("الحصر", "Attendance"), Icons.Rounded.Checklist) {
                    AttendanceHome(store = store, recorder = account.name)
                },
                TabItem("cases", lang.t("الحالات", "Cases"), Icons.Rounded.Description) {
                    CasesScreen(store = store, account = account)
                },
                TabItem("students", lang.t("الطلاب", "Students"), Icons.Rounded.Search) {
                    StudentsScreen(store = store, recorder = account.name)
                },
                TabItem("more", lang.t("المزيد", "More"), Icons.Rounded.MoreHoriz, badge = leave.pending + inbox.unread) {
                    StaffMoreScreen(
                        account = account,
                        note = accountNote,
                        staff = store,
                        leave = leave,
                        notices = notices,
                        inbox = inbox,
                        movements = movements,
                        reports = reports,
                        trips = trips,
                    )
                },
            ),
        )
    }
}

@Composable
fun TodayScreen(store: StaffStore, account: Account) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    val navigator = LocalNavigator.current

    ScreenScaffold(title = lang.t("اليوم", "Today"), refresh = { store.load() }, spacing = 14) {
        val message = store.loadError
        if (message != null && store.data == null) {
            LoadFailure(message) { scope.launch { store.load() } }
        } else if (store.data == null) {
            Loading(Modifier.fillMaxWidth().padding(top = 60.dp))
        } else {
            val marks = store.todayMarks()
            val absent = marks.filter { it.status == "absent" }
            val late = marks.filter { it.status == "late" }
            val casesToday = store.allCases.count { DateText.riyadhDay(it.occurredAt ?: "") == DateText.today() }

            Text(
                DateText.long(DateText.today(), lang.language) + (if (account.school.isEmpty()) "" else " • " + account.school),
                style = Type.subheadline,
                color = Brand.secondary,
            )

            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                TileRow { modifier ->
                    StatTile("${absent.size}", lang.t("غائبون اليوم", "Absent today"), modifier, Tone.RED, Icons.Rounded.Cancel)
                    StatTile("${late.size}", lang.t("متأخرون اليوم", "Late today"), modifier, Tone.AMBER, Icons.Rounded.Schedule)
                }
                TileRow { modifier ->
                    StatTile("${StaffFigures.count(marks, "present")}", lang.t("حاضرون", "Present"), modifier, Tone.GREEN, Icons.Rounded.CheckCircle)
                    StatTile("$casesToday", lang.t("حالات اليوم", "Cases today"), modifier, Tone.BLUE, Icons.AutoMirrored.Rounded.Article)
                }
                TileRow { modifier ->
                    StatTile("${store.followUpCount}", lang.t("حالات تحتاج متابعة", "Cases to follow up"), modifier, Tone.VIOLET, Icons.Rounded.Description)
                    StatTile("${store.activeStudents.size}", lang.t("طلاب المدرسة", "Students"), modifier, Tone.TEAL, Icons.Rounded.Groups)
                }
            }

            if (marks.isEmpty()) {
                EmptyState(
                    icon = Icons.Rounded.Inbox,
                    title = lang.t("لم يبدأ الحصر اليوم", "No roll has been recorded today"),
                    message = lang.t("ستظهر الأسماء هنا بعد تسجيل الحضور.", "Names appear here once attendance is recorded."),
                )
            } else {
                val open: (String) -> Unit = { id ->
                    navigator?.push { StudentDetailView(store = store, studentID = id, recorder = account.name) }
                }
                TodayList(store, lang.t("الغائبون", "Absent"), absent, open)
                TodayList(store, lang.t("المتأخرون", "Late"), late, open)
            }
        }
    }
}

@Composable
private fun TodayList(store: StaffStore, title: String, rows: List<StaffAttendance>, onOpen: (String) -> Unit) {
    if (rows.isEmpty()) return
    SectionHeader(title = title, detail = "${rows.size}")
    Column(Modifier.card(padding = 0.dp)) {
        rows.forEachIndexed { index, mark ->
            val student = store.student(mark.studentId)
            if (student != null) {
                Row(
                    Modifier.fillMaxWidth().clickable { onOpen(student.id) }.padding(horizontal = 16.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(student.name, style = Type.subheadlineBold, color = Brand.text)
                        Text(student.grade + " • " + student.classroom, style = Type.footnote, color = Brand.secondary)
                    }
                    Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary)
                }
                if (index < rows.size - 1) RowDivider()
            }
        }
    }
}

@Composable
fun StudentsScreen(store: StaffStore, recorder: String) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    val navigator = LocalNavigator.current
    var query by remember { mutableStateOf("") }
    var showArchived by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf<StudentDraft?>(null) }
    var menu by remember { mutableStateOf(false) }
    val limit = 100

    ListScaffold(
        title = lang.t("الطلاب", "Students"),
        spacing = 8,
        actions = {
            Box {
                IconButton(onClick = { menu = true }) {
                    Icon(
                        if (showArchived) Icons.Rounded.Archive else Icons.Outlined.Archive,
                        contentDescription = lang.t("إظهار المؤرشفين", "Show archived students"),
                    )
                }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    DropdownMenuItem(
                        text = { Text(lang.t("إظهار المؤرشفين", "Show archived students")) },
                        onClick = {
                            showArchived = !showArchived
                            menu = false
                        },
                        trailingIcon = {
                            if (showArchived) Icon(Icons.Rounded.Check, contentDescription = null)
                        },
                    )
                }
            }
            IconButton(onClick = { adding = StudentDraft.blank }) {
                Icon(Icons.Rounded.PersonAdd, contentDescription = lang.t("إضافة طالب", "Add student"))
            }
        },
        header = {
            SearchField(
                value = query,
                onChange = { query = it },
                placeholder = lang.t("اسم الطالب أو الصف أو الفصل", "Student name, grade or class"),
                modifier = Modifier.padding(horizontal = 18.dp, vertical = 6.dp),
            )
        },
    ) {
        val message = store.loadError
        if (message != null && store.data == null) {
            item("failure") { LoadFailure(message) { scope.launch { store.load() } } }
        } else if (store.data == null) {
            item("loading") { Loading(Modifier.fillMaxWidth().padding(top = 60.dp)) }
        } else {
            val found = store.search(query, includeArchived = showArchived)
            if (found.isEmpty()) {
                item("empty") { EmptyState(icon = Icons.Rounded.Search, title = lang.t("لا توجد نتائج", "No results")) }
            } else {
                items(found.take(limit), key = { it.id }) { student ->
                    StudentRow(student) {
                        navigator?.push { StudentDetailView(store = store, studentID = student.id, recorder = recorder) }
                    }
                }
                if (found.size > limit) {
                    item("more") {
                        GroupCaption(lang.t("يظهر أول $limit طالب. اكتب أكثر لتضييق البحث.", "Showing the first $limit. Type more to narrow down."))
                    }
                }
            }
        }
    }

    val draft = adding
    if (draft != null) {
        FullSheet(onDismiss = { if (!store.saving) adding = null }) {
            StudentFormSheet(store = store, start = draft)
        }
    }
}

@Composable
private fun StudentRow(student: StaffStudent, onOpen: () -> Unit) {
    val lang = LocalLang.current
    val archived = (student.active ?: 1) == 0
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(Brand.card)
            .clickable(onClick = onOpen)
            .padding(horizontal = 16.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(student.name, style = Type.body, color = Brand.text)
            Text(student.grade + " • " + student.classroom, style = Type.footnote, color = Brand.secondary)
        }
        if (archived) {
            Pill(text = lang.t("مؤرشف", "Archived"), tone = Tone.SLATE, icon = Icons.Outlined.Archive)
            Spacer(Modifier.width(6.dp))
        }
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary)
    }
}

@Composable
fun StudentDetailView(store: StaffStore, studentID: String, recorder: String) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()

    var form by remember { mutableStateOf<CaseFormRequest?>(null) }
    var notice by remember { mutableStateOf<CaseRef?>(null) }
    var editing by remember { mutableStateOf<StudentDraft?>(null) }
    var asking by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }

    val student = store.student(studentID)
    val archived = (student?.active ?: 1) == 0

    ScreenScaffold(
        title = student?.name ?: "",
        actions = {
            if (student != null) {
                Box {
                    IconButton(onClick = { menu = true }) {
                        Icon(Icons.Rounded.MoreVert, contentDescription = lang.t("إجراءات", "Actions"))
                    }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        DropdownMenuItem(
                            text = { Text(lang.t("تعديل بيانات الطالب", "Edit student details")) },
                            leadingIcon = { Icon(Icons.Rounded.Edit, contentDescription = null) },
                            onClick = {
                                menu = false
                                editing = StudentDraft(student)
                            },
                        )
                        DropdownMenuItem(
                            text = { Text(if (archived) lang.t("استعادة الطالب", "Restore student") else lang.t("أرشفة الطالب", "Archive student")) },
                            leadingIcon = {
                                Icon(if (archived) Icons.AutoMirrored.Rounded.Undo else Icons.Outlined.Archive, contentDescription = null)
                            },
                            onClick = {
                                menu = false
                                asking = true
                            },
                        )
                    }
                }
            }
        },
    ) {
        if (student == null) {
            EmptyState(icon = Icons.Rounded.PersonSearch, title = lang.t("الطالب غير موجود", "Student not found"))
        } else {
            StudentHeader(
                store = store,
                student = student,
                archived = archived,
                onCall = { dial -> Share.dial(context, dial) },
                onRecordCase = {
                    form = CaseFormRequest(CaseDraft.new(studentID = student.id, schoolStart = store.schoolStart, guardian = student.guardian ?: ""))
                },
            )
            StudentAttendance(store, student)
            StudentCases(store, student) { caseID ->
                navigator?.push { CaseDetailView(store = store, caseID = caseID, recorder = recorder) }
            }
        }
    }

    CaseSheets(store = store, recorder = recorder, form = form, onFormChange = { form = it }, notice = notice, onNoticeChange = { notice = it })
    val change = editing
    if (change != null) {
        FullSheet(onDismiss = { if (!store.saving) editing = null }) {
            StudentFormSheet(store = store, start = change)
        }
    }

    if (asking) {
        ConfirmDialog(
            title = if (archived) {
                lang.t("استعادة الطالب إلى القائمة النشطة؟", "Restore this student to the active list?")
            } else {
                lang.t("أرشفة الطالب مع الاحتفاظ بكل سجلاته؟", "Archive this student and keep all their records?")
            },
            confirmLabel = if (archived) lang.t("استعادة", "Restore") else lang.t("أرشفة", "Archive"),
            destructive = !archived,
            onConfirm = { scope.launch { store.setArchived(studentID, archived = !archived) } },
            onDismiss = { asking = false },
        )
    }

    // The archive answer's error (the iOS screen shows the store's error through the screens around it).
    if (form == null && notice == null && editing == null) {
        ErrorAlert(message = store.actionError, onDismiss = { store.actionError = null })
    }
}

@Composable
private fun StudentHeader(
    store: StaffStore,
    student: StaffStudent,
    archived: Boolean,
    onCall: (String) -> Unit,
    onRecordCase: () -> Unit,
) {
    val lang = LocalLang.current
    val today = store.attendanceByStudent[student.id]?.firstOrNull { it.date.startsWith(DateText.today()) }?.status
    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(student.name, style = Type.title3.copy(fontWeight = FontWeight.Bold), color = Brand.text)
        Text(student.grade + " • " + student.classroom, style = Type.body, color = Brand.secondary)
        if (archived) Pill(text = lang.t("مؤرشف", "Archived"), tone = Tone.SLATE, icon = Icons.Outlined.Archive)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(lang.t("اليوم", "Today"), style = Type.subheadline, color = Brand.secondary, modifier = Modifier.weight(1f))
            if (today != null) {
                Pill(text = AttendanceStyle.label(today, lang), tone = AttendanceStyle.tone(today), icon = AttendanceStyle.icon(today))
            } else {
                Pill(text = lang.t("لم يُسجَّل بعد", "Not recorded yet"), tone = Tone.SLATE, icon = Icons.Rounded.RadioButtonUnchecked)
            }
        }
        val guardian = student.guardian
        if (!guardian.isNullOrEmpty()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Person, contentDescription = null, tint = Brand.solid, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(guardian, style = Type.subheadline, color = Brand.text)
            }
        }
        val dial = StaffFigures.dialable(student.phone)
        if (dial.isNotEmpty()) {
            SoftButton(
                text = lang.t("اتصال بولي الأمر", "Call the guardian"),
                onClick = { onCall(dial) },
                tone = Tone.GREEN,
                icon = Icons.Rounded.Phone,
            )
        }
        if ((student.active ?: 1) != 0) {
            PrimaryButton(text = lang.t("تسجيل حالة", "Record a case"), onClick = onRecordCase, icon = Icons.Rounded.AddCircle)
        }
    }
}

@Composable
private fun StudentAttendance(store: StaffStore, student: StaffStudent) {
    val lang = LocalLang.current
    val rows = store.attendanceByStudent[student.id] ?: emptyList()
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        SectionHeader(title = lang.t("الحضور", "Attendance"))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            AttendanceTile("present", lang.t("حضور", "Present"), store.attendanceTotal(student.id, "present", rows), Modifier.weight(1f))
            AttendanceTile("late", lang.t("تأخر", "Late"), store.attendanceTotal(student.id, "late", rows), Modifier.weight(1f))
            AttendanceTile("absent", lang.t("غياب", "Absent"), store.attendanceTotal(student.id, "absent", rows), Modifier.weight(1f))
        }
        if (rows.isNotEmpty()) {
            val shown = rows.take(14)
            Column(Modifier.card(padding = 0.dp)) {
                shown.forEachIndexed { index, row ->
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(DateText.long(row.date, lang.language), style = Type.subheadline, color = Brand.text, modifier = Modifier.weight(1f))
                        Pill(text = AttendanceStyle.label(row.status, lang), tone = AttendanceStyle.tone(row.status))
                    }
                    if (index < shown.size - 1) RowDivider()
                }
            }
        }
    }
}

@Composable
private fun AttendanceTile(status: String, title: String, count: Int, modifier: Modifier = Modifier) {
    val tone = AttendanceStyle.tone(status)
    Column(
        modifier.clip(RoundedCornerShape(12.dp)).background(tone.soft).padding(vertical = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text("$count", style = Type.title3.copy(fontWeight = FontWeight.Bold), color = tone.ink)
        Text(title, style = Type.caption, color = Brand.secondary)
    }
}

@Composable
private fun StudentCases(store: StaffStore, student: StaffStudent, onOpen: (String) -> Unit) {
    val lang = LocalLang.current
    val rows = store.casesByStudent[student.id] ?: emptyList()
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        SectionHeader(title = lang.t("الحالات", "Cases"), detail = "${rows.size}")
        if (rows.isEmpty()) {
            EmptyState(icon = Icons.Rounded.Verified, title = lang.t("لا توجد حالات", "No cases"))
        } else {
            val shown = rows.take(20)
            Column(Modifier.card(padding = 0.dp)) {
                shown.forEachIndexed { index, row ->
                    Column(
                        Modifier.fillMaxWidth().clickable { onOpen(row.id) }.padding(horizontal = 16.dp, vertical = 9.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                CaseKinds.typeName(row.type, lang),
                                style = Type.subheadlineBold,
                                color = Brand.text,
                                modifier = Modifier.weight(1f),
                            )
                            val pill = FollowStyle.pill(row.followStatus, lang)
                            if (pill != null) Pill(text = pill.first, tone = pill.second)
                        }
                        val date = row.occurredAt
                        if (!date.isNullOrEmpty()) {
                            Text(DateText.stamp(date, lang.language), style = Type.footnote, color = Brand.secondary)
                        }
                        val details = row.details
                        if (!details.isNullOrEmpty()) {
                            Text(details, style = Type.footnote, color = Brand.secondary, maxLines = 3, overflow = TextOverflow.Ellipsis)
                        }
                    }
                    if (index < shown.size - 1) RowDivider()
                }
            }
        }
    }
}
