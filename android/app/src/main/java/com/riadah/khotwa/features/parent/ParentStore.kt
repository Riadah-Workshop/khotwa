package com.riadah.khotwa.features.parent

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.Child
import com.riadah.khotwa.core.Done
import com.riadah.khotwa.core.LeaveCancel
import com.riadah.khotwa.core.LeaveCreate
import com.riadah.khotwa.core.LeaveList
import com.riadah.khotwa.core.LeaveRequest
import com.riadah.khotwa.core.ParentStatus
import com.riadah.khotwa.core.RemoteStore
import com.riadah.khotwa.core.get
import com.riadah.khotwa.core.post
import com.riadah.khotwa.features.cafeteria.PasswordChange
import com.riadah.khotwa.features.cafeteria.PasswordChanged

/** The parent's data: the children (across every school the mobile number is linked to) and the leave requests. */
class ParentStore(env: AppEnv = AppEnv.get()) : RemoteStore(env) {
    var status: ParentStatus? by mutableStateOf(null)
    var leaves: LeaveList? by mutableStateOf(null)
    var sending: Boolean by mutableStateOf(false)
    /** The child the tabs are showing (the key the server gives; two schools can share a student number). */
    var selectedKey: String? by mutableStateOf(null)

    val children: List<Child> get() = status?.students ?: emptyList()

    /** The chosen child, or the first one. */
    val selected: Child?
        get() {
            val key = selectedKey
            if (key != null) children.firstOrNull { it.listID == key }?.let { return it }
            return children.firstOrNull()
        }

    fun select(child: Child) {
        selectedKey = child.listID
    }

    suspend fun load() {
        loading = true
        loadError = null
        try {
            run { api.get<ParentStatus>("/api/parent/status") }?.let { value ->
                status = value
                val key = selectedKey
                if (key != null && value.students.none { it.listID == key }) selectedKey = null
            }
            if (loadError == null) run { api.get<LeaveList>("/api/parent/leave") }?.let { leaves = it }
        } finally {
            loading = false
        }
    }

    suspend fun reloadLeaves() {
        run(asAction = true) { api.get<LeaveList>("/api/parent/leave") }?.let { leaves = it }
    }

    /** Sends a new leave request. Returns true when the school received it. */
    suspend fun requestLeave(child: Child, day: String, reason: String): Boolean {
        val schoolId = child.schoolId
        if (schoolId.isNullOrEmpty()) {
            actionError = lang.t("تعذر تحديد مدرسة الابن.", "The child's school could not be identified.")
            return false
        }
        sending = true
        try {
            val body = LeaveCreate(schoolId = schoolId, studentId = child.id, date = day, reason = reason)
            run(asAction = true) { api.post<Done, LeaveCreate>("/api/parent/leave", body) } ?: return false
            reloadLeaves()
            return true
        } finally {
            sending = false
        }
    }

    suspend fun cancel(request: LeaveRequest) {
        sending = true
        try {
            run(asAction = true) { api.post<Done, LeaveCancel>("/api/parent/leave", LeaveCancel(id = request.id)) }
            reloadLeaves()
        } finally {
            sending = false
        }
    }

    /** Changes the password. The server ends every session of the account on success, so the caller signs out afterwards. */
    suspend fun changePassword(old: String, new: String): Boolean {
        sending = true
        try {
            return run(asAction = true) {
                api.post<PasswordChanged, PasswordChange>("/api/parent/password", PasswordChange(oldPassword = old, newPassword = new))
            } != null
        } finally {
            sending = false
        }
    }
}
