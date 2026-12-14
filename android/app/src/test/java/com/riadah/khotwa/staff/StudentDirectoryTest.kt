package com.riadah.khotwa.staff

import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.features.staff.StudentDirectory
import com.riadah.khotwa.features.staff.StudentDraft
import com.riadah.khotwa.features.staff.StudentPayload
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger

/** Adding, changing and archiving students (ios/KhotwaTests/StudentDirectoryTests.swift). */
class StudentDirectoryTest {
    private lateinit var stub: StaffStub

    @Before
    fun start() {
        stub = StaffStub().start()
    }

    @After
    fun stop() {
        stub.stop()
    }

    private fun answers(post: Pair<Int, String>) {
        stub.answers(post = post, get = StaffAttendanceFixtures.staffData)
    }

    private fun good(): StudentDraft = StudentDraft.blank.copy(
        name = "  سارة أحمد ",
        grade = " الصف الأول",
        classroom = "أ ",
        guardian = " أحمد ",
        phone = "٠٥٠١٢٣٤٥٦٧",
        notes = " ملاحظة ",
    )

    private fun op(request: SeenRequest): String? = request.json["op"]?.jsonPrimitive?.content

    // MARK: The rules

    @Test
    fun theNumberRuleIsTheWebsites() {
        for (good in listOf("", "0501234567", "+966 50 123 4567", "(050) 123-4567", "05012345678901234567890123456")) {
            assertTrue(good, StudentDirectory.phoneAllowed(good))
        }
        for (bad in listOf("050x", "٠٥٠١٢٣٤٥٦٧", "05.01", "050/123", "abc")) {
            assertFalse(bad, StudentDirectory.phoneAllowed(bad))
        }
    }

    @Test
    fun aStudentIsCheckedBeforeItIsSent() {
        var draft = StudentDraft.blank
        assertEquals("اكتب اسم الطالب (حرفان على الأقل)", StudentDirectory.problem(draft, arabic = true))
        draft = draft.copy(name = "س")
        assertNotNull(StudentDirectory.problem(draft, arabic = false))
        draft = draft.copy(name = "سارة")
        assertEquals("Grade and class are required", StudentDirectory.problem(draft, arabic = false))
        draft = draft.copy(grade = "الأول")
        assertNotNull("a class is required too", StudentDirectory.problem(draft, arabic = true))
        draft = draft.copy(classroom = "أ")
        assertNull(StudentDirectory.problem(draft, arabic = true))
        draft = draft.copy(phone = "٠٥٠١٢٣٤٥٦٧")
        assertNull("Arabic digits are turned into Latin ones, which the route needs", StudentDirectory.problem(draft, arabic = true))
        draft = draft.copy(phone = "05-ab")
        assertEquals("The parent's number accepts digits and + ( ) - only", StudentDirectory.problem(draft, arabic = false))
        draft = draft.copy(phone = "1".repeat(31))
        assertNotNull("at most 30 characters", StudentDirectory.problem(draft, arabic = true))
        draft = draft.copy(phone = "", name = "ن".repeat(151))
        assertNotNull("a name has at most 150 letters", StudentDirectory.problem(draft, arabic = true))
    }

    @Test
    fun whatIsSentIsTrimmedWithLatinDigitsAndNoIdForANewStudent() {
        val payload = good().payload
        assertNull(payload.id)
        assertEquals(
            listOf("سارة أحمد", "الصف الأول", "أ", "أحمد", "0501234567", "ملاحظة"),
            listOf(payload.name, payload.grade, payload.classroom, payload.guardian, payload.phone, payload.notes),
        )
        val json = Json.parseToJsonElement(KhotwaJson.encodeToString(StudentPayload.serializer(), payload)).jsonObject
        assertNull("a new student has no id key", json["id"])
        assertEquals(setOf("name", "grade", "classroom", "guardian", "phone", "notes"), json.keys)
    }

    @Test
    fun anExistingStudentKeepsHisIdAndReadsHisFields() {
        val student = StaffStudent(
            id = "s1", name = "سارة أحمد", grade = "الصف الأول", classroom = "أ", guardian = "أحمد", phone = "0501234567", active = 1,
            notes = "ملاحظة",
        )
        val draft = StudentDraft(student)
        assertEquals("s1", draft.id)
        assertEquals("ملاحظة", draft.notes)
        assertEquals("s1", draft.payload.id)
        val empty = StudentDraft(
            StaffStudent(id = "s2", name = "منى", grade = "الأول", classroom = "ب", guardian = null, phone = null, active = 1, notes = null),
        )
        assertEquals(listOf("", "", ""), listOf(empty.guardian, empty.phone, empty.notes))
    }

    @Test
    fun theFinderListsArchivedStudentsOnlyWhenAsked() = runTest {
        val store = stub.store()
        answers(post = 200 to "{}")
        store.load()
        assertEquals("an archived student is not offered", listOf("s1"), store.search("").map { it.id })
        assertEquals(setOf("s1", "s2"), store.search("", includeArchived = true).map { it.id }.toSet())
        assertEquals(listOf("s2"), store.search("منى", includeArchived = true).map { it.id })
        assertTrue(store.search("منى").isEmpty())
    }

    // MARK: The store

    @Test
    fun addingAStudentPostsTheStudentAndLoadsTheDataAgain() = runTest {
        val store = stub.store()
        answers(post = 200 to """{"ok":true}""")
        store.load()
        val done = store.saveStudent(good())
        assertTrue(done)
        val sent = stub.posts
        assertEquals("a new student does not ask for the class lists to be updated", 1, sent.size)
        val first = sent[0].json
        assertEquals("student", op(sent[0]))
        val data = first.getValue("data").jsonObject
        assertEquals("سارة أحمد", data.getValue("name").jsonPrimitive.content)
        assertEquals("0501234567", data.getValue("phone").jsonPrimitive.content)
        assertNull(data["id"])
        assertEquals("the data was loaded again", 2, stub.gets.size)
        assertFalse(store.saving)
    }

    @Test
    fun changingAStudentThenUpdatesTheClassLists() = runTest {
        val store = stub.store()
        answers(post = 200 to """{"ok":true}""")
        store.load()
        val done = store.saveStudent(good().copy(id = "s1"))
        assertTrue(done)
        assertEquals("as the website does after a change", listOf("student", "attendance-roster-sync"), stub.posts.map { op(it) })
        val data = stub.posts[0].json.getValue("data").jsonObject
        assertEquals("s1", data.getValue("id").jsonPrimitive.content)
    }

    @Test
    fun aFailedClassListUpdateKeepsTheFormOpenAndShowsTheMessage() = runTest {
        val store = stub.store()
        answers(post = 200 to """{"ok":true}""")
        store.load()
        val writes = AtomicInteger(0)
        stub.answer = { request ->
            if (request.method != "POST") {
                200 to StaffAttendanceFixtures.staffData
            } else if (writes.incrementAndGet() == 1) {
                200 to """{"ok":true}"""
            } else {
                400 to """{"error":"تعذر تحديث القوائم"}"""
            }
        }
        val done = store.saveStudent(good().copy(id = "s1"))
        assertFalse("the student is saved but the lists are not: the form stays so that saving again repeats the step", done)
        assertEquals("تعذر تحديث القوائم", store.actionError)
        assertEquals(2, writes.get())
    }

    @Test
    fun aRefusedSaveShowsTheServersMessageAndSyncsNothing() = runTest {
        val store = stub.store()
        answers(post = 404 to """{"error":"الطالب غير موجود"}""")
        store.load()
        val done = store.saveStudent(good().copy(id = "gone"))
        assertFalse(done)
        assertEquals("الطالب غير موجود", store.actionError)
        assertEquals(1, stub.posts.size)
    }

    @Test
    fun archivingAndRestoring() = runTest {
        val store = stub.store()
        answers(post = 200 to """{"ok":true}""")
        store.load()
        val archived = store.setArchived("s1", archived = true)
        assertTrue(archived)
        val restored = store.setArchived("s2", archived = false)
        assertTrue(restored)
        val sent = stub.posts.map { it.json }
        assertEquals("archive", sent[0].getValue("op").jsonPrimitive.content)
        val first = sent[0].getValue("data").jsonObject
        assertEquals("s1", first.getValue("id").jsonPrimitive.content)
        assertEquals("archiving sends active: false", false, first.getValue("active").jsonPrimitive.boolean)
        val second = sent[1].getValue("data").jsonObject
        assertEquals(true, second.getValue("active").jsonPrimitive.boolean)
    }
}
