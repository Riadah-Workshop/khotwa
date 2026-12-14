package com.riadah.khotwa.features.staff

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.AddCircle
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.DirectionsBus
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.StaffTrip
import com.riadah.khotwa.core.StaffTripData
import com.riadah.khotwa.core.StaffTripStudent
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.LocalNavigator
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.launch

/** «موافقات الرحلات والأنشطة»: the trips and activities the school asked parents to agree to, a new one, and each parent's answer. */
@Composable
fun TripsScreen(store: TripStore, staff: StaffStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var creating by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }

    val school = staff.schoolName.ifEmpty { AttendanceLogic.fallbackSchool }

    LaunchedEffect(Unit) {
        if (staff.data == null) staff.load()
        store.load()
    }

    ScreenScaffold(
        title = lang.t("موافقات الرحلات والأنشطة", "Trip and activity consents"),
        actions = {
            IconButton(onClick = { creating = true }) {
                Icon(Icons.Rounded.AddCircle, contentDescription = lang.t("إضافة نشاط أو رحلة", "Add activity or trip"), tint = Brand.solid)
            }
        },
        refresh = { store.load() },
    ) {
        val data = store.data
        val failure = store.loadError
        when {
            failure != null && data == null -> LoadFailure(failure) { scope.launch { store.load() } }
            data != null -> TripsList(store, staff, data, school, notice, lang)
            else -> Loading()
        }
    }

    if (creating) {
        FullSheet(onDismiss = { store.actionError = null; creating = false }) {
            TripFormSheet(store = store, staff = staff, onSaved = {
                notice = lang.t(
                    "تم تجهيز الموافقات. الطباعة وفتح واتساب لا يسجّلان موافقة ولي الأمر.",
                    "Consents are ready. Printing and opening WhatsApp do not record the parent's consent.",
                )
            })
        }
    }
}

@Composable
private fun TripsList(store: TripStore, staff: StaffStore, data: StaffTripData, school: String, notice: String?, lang: LanguageStore) {
    val navigator = LocalNavigator.current
    val trips = TripLogic.newestFirst(data.trips)

    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            lang.t(
                "جهّز النموذج للطباعة أو رسالة لولي الأمر. لا يحتاج ولي الأمر إلى حساب أو تسجيل دخول. تُسجّل الاستجابة يدويًا بعد استلامها.",
                "Prepare a printable form or a parent message. Parents do not need an account or sign-in. Record responses manually after receiving them.",
            ),
            style = Type.subheadline,
            color = Brand.text,
        )
        if (notice != null) TripNoticeLine(notice, Type.subheadline)
    }

    Column {
        GroupCaption(lang.t("الموافقات المحفوظة", "Saved consents"))
        Column(Modifier.groupCard()) {
            if (trips.isEmpty()) {
                EmptyState(icon = Icons.Rounded.DirectionsBus, title = lang.t("لا توجد رحلات أو أنشطة بعد.", "No trips or activities yet."))
            }
            trips.forEachIndexed { index, trip ->
                if (index > 0) RowDivider()
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clickable {
                            navigator?.push {
                                TripDetailScreen(
                                    store = store,
                                    tripID = trip.id,
                                    school = school,
                                    principal = staff.data?.settings?.get("principal") ?: "",
                                )
                            }
                        }
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    TripCard(trip, data.participants, lang, Modifier.weight(1f))
                    Spacer(Modifier.width(8.dp))
                    Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary)
                }
            }
        }
    }
}

@Composable
private fun TripCard(trip: StaffTrip, rows: List<StaffTripStudent>, lang: LanguageStore, modifier: Modifier) {
    val mine = rows.filter { it.tripId == trip.id }
    val counts = TripLogic.counts(mine)
    val arabic = lang.language.isArabic
    val meeting = TripLogic.formatTime(trip.meetingTime, arabic, latinDigits = true)
    val back = TripLogic.formatTime(trip.returnTime, arabic, latinDigits = true)
    val time = DateText.medium(trip.eventDate, lang.language) + " · " + meeting + " – " + back
    Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(trip.title, style = Type.subheadlineBold, color = Brand.text, modifier = Modifier.weight(1f))
            Pill(TripLogic.kindName(trip.kind ?: "trip", lang), tone = Tone.TEAL)
            if ((trip.status ?: "open") == "closed") Pill(lang.t("مغلقة", "Closed"), tone = Tone.SLATE)
        }
        Text(time, style = Type.footnote, color = Brand.text)
        Text(lang.t("المشرف المسؤول", "Supervising staff member") + ": " + trip.supervisor, style = Type.footnote, color = Brand.secondary)
        TripCountsLine(counts, lang)
    }
}

/** The three answer counts as coloured labels. */
@Composable
internal fun TripCountsLine(counts: TripLogic.Counts, lang: LanguageStore) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Pill(counts.approved.toString() + " " + TripLogic.responseName("approved", lang), tone = Tone.GREEN)
        Pill(counts.declined.toString() + " " + TripLogic.responseName("declined", lang), tone = Tone.RED)
        Pill(counts.pending.toString() + " " + TripLogic.responseName("pending", lang), tone = Tone.AMBER)
    }
}

/** A green line with a tick: something was done («Message copied», «Request saved»). */
@Composable
internal fun TripNoticeLine(text: String, style: androidx.compose.ui.text.TextStyle) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = Tone.GREEN.ink, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(6.dp))
        Text(text, style = style, color = Tone.GREEN.ink)
    }
}
