package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.DirectionsBus
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Inbox
import androidx.compose.material.icons.rounded.MeetingRoom
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.Account
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.features.common.AccountScreen
import com.riadah.khotwa.features.inbox.InboxScreen
import com.riadah.khotwa.features.inbox.InboxStore
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.LocalNavigator
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.groupCard

/**
 * «المزيد»: the Student Affairs agent's other work (leave requests, reports, admissions, group registration, trip consents, notices to
 * parents, his inbox, and the rest as it arrives) and the account.
 */
@Composable
fun StaffMoreScreen(
    account: Account,
    note: String,
    staff: StaffStore,
    leave: LeaveReviewStore,
    notices: NoticeStore,
    inbox: InboxStore,
    movements: MovementsStore,
    reports: ReportStore,
    trips: TripStore,
) {
    val lang = LocalLang.current
    val navigator = LocalNavigator.current
    val open: (@Composable () -> Unit) -> Unit = { page -> navigator?.push(page) }

    ScreenScaffold(title = lang.t("المزيد", "More"), spacing = 18) {
        Column {
            GroupCaption(lang.t("الخدمات", "Services"))
            Column(Modifier.groupCard()) {
                MoreRow(lang.t("طلبات الاستئذان", "Leave requests"), Icons.Rounded.MeetingRoom, Tone.AMBER, leave.pending) {
                    open { LeaveReviewScreen(store = leave) }
                }
                RowDivider(start = 62.dp)
                MoreRow(lang.t("تقارير الحضور والغياب", "Attendance and absence reports"), Icons.Rounded.BarChart, Tone.BLUE, 0) {
                    open { AttendanceReportScreen(store = reports, school = account.school) }
                }
                RowDivider(start = 62.dp)
                MoreRow(lang.t("القبول والنقل", "Admissions and transfers"), Icons.Rounded.PersonAdd, Tone.GREEN, 0) {
                    open {
                        MovementsScreen(
                            store = movements,
                            staff = staff,
                            school = account.school,
                            responsible = if (staff.deputyName.isEmpty()) account.name else staff.deputyName,
                        )
                    }
                }
                RowDivider(start = 62.dp)
                MoreRow(lang.t("التسجيل الجماعي", "Group case entry"), Icons.Rounded.Groups, Tone.AMBER, 0) {
                    open { BatchCasesScreen(staff = staff) }
                }
                RowDivider(start = 62.dp)
                MoreRow(lang.t("موافقات الرحلات والأنشطة", "Trip and activity consents"), Icons.Rounded.DirectionsBus, Tone.TEAL, 0) {
                    open { TripsScreen(store = trips, staff = staff) }
                }
                RowDivider(start = 62.dp)
                MoreRow(lang.t("إشعار لأولياء الأمور", "Notify parents"), Icons.Rounded.NotificationsActive, Tone.TEAL, 0) {
                    open { NoticesScreen(staff = staff, store = notices) }
                }
                RowDivider(start = 62.dp)
                MoreRow(lang.t("رسالة جماعية", "Group message"), Icons.AutoMirrored.Rounded.Chat, Tone.VIOLET, 0) {
                    open { GroupMessageScreen(staff = staff) }
                }
                RowDivider(start = 62.dp)
                MoreRow(lang.t("الرسائل", "Messages"), Icons.Rounded.Inbox, Tone.BLUE, inbox.unread) {
                    open { InboxScreen(store = inbox, embedded = true) }
                }
            }
        }
        Column(Modifier.groupCard()) {
            MoreRow(lang.t("حسابي", "My account"), Icons.Rounded.AccountCircle, Tone.SLATE, 0) {
                open { AccountScreen(account, note = note) }
            }
        }
    }
}

/** One row of «المزيد»: a coloured icon square, the title, a red count when there is something waiting. */
@Composable
private fun MoreRow(title: String, icon: ImageVector, tone: Tone, badge: Int, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            Modifier.size(34.dp).clip(RoundedCornerShape(9.dp)).background(tone.soft),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = null, tint = tone.ink, modifier = Modifier.size(20.dp))
        }
        Text(title, style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
        if (badge > 0) {
            Text(
                badge.toString(),
                style = Type.caption.copy(fontWeight = FontWeight.Bold),
                color = Color.White,
                modifier = Modifier.clip(CircleShape).background(Tone.RED.ink).padding(horizontal = 8.dp, vertical = 2.dp),
            )
        }
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary)
    }
}
