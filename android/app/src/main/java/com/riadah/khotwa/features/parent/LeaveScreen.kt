package com.riadah.khotwa.features.parent

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowDropDown
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.Child
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

private const val MIN_REASON = 3
private const val MAX_REASON = 500

/** The new request form: which child, which day, why. Shown in a sheet (FullSheet) over the follow-up tab. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LeaveFormView(store: ParentStore, preselected: Child?) {
    val lang = LocalLang.current
    val close = LocalSheetClose.current
    val scope = rememberCoroutineScope()

    var childKey by remember { mutableStateOf(preselected?.listID ?: store.children.firstOrNull()?.listID ?: "") }
    var date by remember { mutableStateOf(DateText.todayDate()) }
    var reason by remember { mutableStateOf("") }
    var choosingChild by remember { mutableStateOf(false) }
    var choosingDate by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) { store.actionError = null }

    val first = DateText.todayDate()
    val last = DateText.addingDays((store.leaves?.daysAhead ?: 30).toLong())
    val selected = store.children.firstOrNull { it.listID == childKey }
    val length = reason.trim().length
    val canSend = selected != null && length >= MIN_REASON && length <= MAX_REASON && !store.sending

    fun send() {
        val child = selected ?: return
        scope.launch {
            val sent = store.requestLeave(child = child, day = DateText.day(date), reason = reason.trim())
            if (sent) close?.invoke()
        }
    }

    ScreenScaffold(
        title = lang.t("طلب استئذان", "Leave request"),
        spacing = 6,
        actions = {
            if (store.sending) {
                CircularProgressIndicator(strokeWidth = 2.dp, color = Brand.solid, modifier = Modifier.padding(horizontal = 16.dp).size(20.dp))
            } else {
                TextButton(onClick = { send() }, enabled = canSend) { Text(lang.t("إرسال", "Send"), style = Type.headline) }
            }
        },
    ) {
        GroupCaption(lang.t("الابن", "Child"))
        Box {
            Row(
                modifier = Modifier.clip(RoundedCornerShape(Brand.radius)).clickable { choosingChild = true }.card(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(lang.t("الابن", "Child"), style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
                Text(selected?.name ?: "", style = Type.body, color = Brand.secondary)
                Icon(Icons.Rounded.ArrowDropDown, contentDescription = null, tint = Brand.secondary)
            }
            DropdownMenu(expanded = choosingChild, onDismissRequest = { choosingChild = false }) {
                for (child in store.children) {
                    DropdownMenuItem(
                        text = { Text(child.name) },
                        onClick = {
                            childKey = child.listID
                            choosingChild = false
                        },
                    )
                }
            }
        }

        GroupCaption(lang.t("تاريخ الاستئذان", "Day of leave"), modifier = Modifier.padding(top = 10.dp))
        Row(
            modifier = Modifier.clip(RoundedCornerShape(Brand.radius)).clickable { choosingDate = true }.card(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(lang.t("التاريخ", "Date"), style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
            Text(DateText.medium(DateText.day(date), lang.language), style = Type.body, color = Brand.solid)
        }

        GroupCaption(lang.t("السبب", "Reason"), modifier = Modifier.padding(top = 10.dp))
        OutlinedTextField(
            value = reason,
            onValueChange = { reason = it },
            modifier = Modifier.fillMaxWidth().heightIn(min = 110.dp),
            shape = RoundedCornerShape(Brand.radius),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = Brand.card,
                unfocusedContainerColor = Brand.card,
                unfocusedBorderColor = Color.Transparent,
                focusedBorderColor = Brand.solid,
            ),
        )
        GroupCaption("$length / $MAX_REASON")

        val error = store.actionError
        if (error != null) {
            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(error, style = Type.body, color = Tone.RED.ink)
            }
        }
    }

    if (choosingDate) {
        val firstMillis = utcMillis(first)
        val lastMillis = utcMillis(last)
        val state = rememberDatePickerState(
            initialSelectedDateMillis = utcMillis(date),
            yearRange = first.year..last.year,
            selectableDates = object : SelectableDates {
                override fun isSelectableDate(utcTimeMillis: Long): Boolean = utcTimeMillis in firstMillis..lastMillis
                override fun isSelectableYear(year: Int): Boolean = year in first.year..last.year
            },
        )
        DatePickerDialog(
            onDismissRequest = { choosingDate = false },
            confirmButton = {
                TextButton(onClick = {
                    state.selectedDateMillis?.let { date = Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate() }
                    choosingDate = false
                }) { Text(lang.t("تم", "Done")) }
            },
            dismissButton = { TextButton(onClick = { choosingDate = false }) { Text(lang.t("إلغاء", "Cancel")) } },
        ) {
            DatePicker(state = state)
        }
    }
}

/** The date picker counts days as midnight UTC. */
private fun utcMillis(day: LocalDate): Long = day.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
