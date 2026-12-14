package com.riadah.khotwa.parent

import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.LeaveCancel
import com.riadah.khotwa.core.LeaveCreate
import com.riadah.khotwa.core.LeaveList
import com.riadah.khotwa.core.ParentStatus
import com.riadah.khotwa.core.SessionAnswer
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The parent assertions of ios/KhotwaTests/ModelsTests.swift (the answers ParentStore and ParentPasswordFirst read). */
class ParentModelsTest {
    private val parentStatus = """
    {"students":[{"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ",
      "attendance":[{"id":"a1","date":"2026-12-10","status":"present"},{"id":"a2","date":"2026-12-09","status":"late"}],
      "cases":[{"id":"c1","type":"التأخر الصباحي","date":"2026-12-09T05:10:00.000Z","followStatus":"open","arrivalTime":"07:20","exitTime":""}],
      "attendanceCounts":{"present":10,"late":1},"caseCounts":{"التأخر الصباحي":1},
      "schoolId":"a3f9c19bb2ef","schoolName":"مدرسة أ","key":"a3f9c19bb2ef:s1"}],
     "schoolCount":1,"updatedAt":"2026-12-10T10:00:00.000Z"}
    """

    private val leaves = """
    {"today":"2026-12-10","daysAhead":30,"requests":[
      {"id":"r1","schoolId":"a3f9c19bb2ef","schoolName":"مدرسة أ","studentId":"s1","studentName":"سارة أحمد","grade":"الصف الأول","classroom":"أ",
       "date":"2026-12-14","reason":"موعد طبي","status":"pending","createdAt":"2026-12-10T08:00:00.000Z","decidedAt":"","note":""},
      {"id":"r2","schoolId":"a3f9c19bb2ef","schoolName":"مدرسة أ","studentId":"s1","studentName":"سارة أحمد","grade":"الصف الأول","classroom":"أ",
       "date":"2026-12-01","reason":"سفر","status":"approved","createdAt":"2026-11-28T08:00:00.000Z","decidedAt":"2026-11-29T08:00:00.000Z","note":"تمت الموافقة"}]}
    """

    private fun encoded(json: String): JsonObject = KhotwaJson.parseToJsonElement(json).jsonObject

    @Test
    fun temporaryPasswordFlag() {
        // The server adds mustChangePassword only for a parent still on the school's temporary password; otherwise it is absent.
        val plain = KhotwaJson.decodeFromString(
            SessionAnswer.serializer(),
            """{"status":"ready","account":{"role":"parent","name":"","school":"","phoneTail":"567"}}""",
        )
        assertNull(plain.account?.mustChangePassword)
        val temporary = KhotwaJson.decodeFromString(
            SessionAnswer.serializer(),
            """{"status":"ready","account":{"role":"parent","name":"","school":"","phoneTail":"567","mustChangePassword":true}}""",
        )
        assertEquals(true, temporary.account?.mustChangePassword)
    }

    @Test
    fun parentStatus() {
        val status = KhotwaJson.decodeFromString(ParentStatus.serializer(), parentStatus)
        assertEquals(1, status.students.size)
        val child = status.students[0]
        assertEquals("سارة أحمد", child.name)
        assertEquals("a3f9c19bb2ef:s1", child.listID)
        assertEquals("present", child.status("2026-12-10"))
        assertNull(child.status("2026-12-11"))
        assertEquals(10, child.attendanceCounts["present"])
        assertEquals("open", child.cases[0].followStatus)
        assertEquals("07:20", child.cases[0].arrivalTime)
    }

    @Test
    fun leaveList() {
        val list = KhotwaJson.decodeFromString(LeaveList.serializer(), leaves)
        assertEquals(30, list.daysAhead)
        assertEquals(listOf("pending", "approved"), list.requests.map { it.status })
        assertEquals("تمت الموافقة", list.requests[1].note)
    }

    @Test
    fun leaveBodiesMatchWhatTheServerReads() {
        val create = encoded(
            KhotwaJson.encodeToString(LeaveCreate.serializer(), LeaveCreate(schoolId = "sch", studentId = "s1", date = "2026-12-14", reason = "موعد")),
        )
        assertEquals("create", create["op"]?.jsonPrimitive?.content)
        assertEquals("sch", create["schoolId"]?.jsonPrimitive?.content)
        assertEquals("s1", create["studentId"]?.jsonPrimitive?.content)
        assertEquals("2026-12-14", create["date"]?.jsonPrimitive?.content)
        assertEquals("موعد", create["reason"]?.jsonPrimitive?.content)

        val cancel = encoded(KhotwaJson.encodeToString(LeaveCancel.serializer(), LeaveCancel(id = "r1")))
        assertEquals("cancel", cancel["op"]?.jsonPrimitive?.content)
        assertEquals("r1", cancel["id"]?.jsonPrimitive?.content)
    }
}
