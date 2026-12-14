package com.riadah.khotwa.staff

import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.features.staff.StaffStore
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import okhttp3.CookieJar
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest

/** Server answers as GET /api/data sends them to Student Affairs (the matching entries of ios/KhotwaTests/Fixtures.swift). */
internal object StaffAttendanceFixtures {
    val staffData = """
    {"students":[
       {"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ","guardian":"أحمد","phone":"0501234567","notes":"","active":1,"createdAt":"x","updatedAt":"x"},
       {"id":"s2","name":"منى خالد","grade":"الصف الأول","classroom":"ب","guardian":"","phone":"","notes":"","active":0,"createdAt":"x","updatedAt":"x"}],
     "cases":[{"id":"c1","studentId":"s1","type":"التأخر الصباحي","occurredAt":"2026-12-09T05:10:00.000Z","details":"","followStatus":"open","deletedAt":""},
              {"id":"c2","studentId":"s1","type":"الاستئذان","occurredAt":"2026-12-01T05:10:00.000Z","details":"","followStatus":"closed","deletedAt":"2026-12-02"}],
     "attendance":[{"id":"a1","roundId":"r","studentId":"s1","date":"2026-12-10","status":"absent"},
                   {"id":"a2","roundId":"r","studentId":"s1","date":"2026-12-09","status":"present"}],
     "settings":{},"contacts":[],"followups":[],"user":{"name":"وكيل","email":"x@y.z"}}
    """

    // Attendance as GET /api/data sends it: two classes, one approved round on 2026-12-10, a student who joined the class afterwards, notices.
    val staffAttendance = """
    {"students":[
       {"id":"s1","name":"سارة أحمد","grade":"الأول","classroom":"أ","guardian":"أحمد","phone":"0501234567","active":1},
       {"id":"s2","name":"منى خالد","grade":"الأول","classroom":"أ","guardian":"","phone":"","active":1},
       {"id":"s3","name":"ليلى سعد","grade":"الأول","classroom":"ب","guardian":"سعد","phone":"0507654321","active":1},
       {"id":"s4","name":"نورة علي","grade":"الثاني","classroom":"أ","guardian":"","phone":"","active":0},
       {"id":"s5","name":"هند عمر","grade":"الأول","classroom":"أ","guardian":"","phone":"0501112222","active":1}],
     "cases":[],
     "attendanceRounds":[
       {"id":"[\"2026-12-10\",\"الأول\",\"أ\"]","date":"2026-12-10","grade":"الأول","classroom":"أ","revision":2,"completed":1,"total":2,"actor":"وكيل","actorId":"u","savedAt":"2026-12-10T05:00:00.000Z","commitToken":"t"},
       {"id":"[\"2026-12-09\",\"الأول\",\"ب\"]","date":"2026-12-09","grade":"الأول","classroom":"ب","revision":1,"completed":1,"total":1,"actor":"وكيل","actorId":"u","savedAt":"2026-12-09T05:00:00.000Z","commitToken":"t"}],
     "attendance":[
       {"id":"2026-12-10:s1","roundId":"[\"2026-12-10\",\"الأول\",\"أ\"]","studentId":"s1","date":"2026-12-10","name":"سارة أحمد","grade":"الأول","classroom":"أ","status":"absent","notes":"مريضة","actor":"وكيل","actorId":"u","updatedAt":"2026-12-10T05:00:00.000Z"},
       {"id":"2026-12-10:s2","roundId":"[\"2026-12-10\",\"الأول\",\"أ\"]","studentId":"s2","date":"2026-12-10","name":"منى خالد","grade":"الأول","classroom":"أ","status":"present","notes":"","actor":"وكيل","actorId":"u","updatedAt":"2026-12-10T05:00:00.000Z"},
       {"id":"2026-12-09:s3","roundId":"[\"2026-12-09\",\"الأول\",\"ب\"]","studentId":"s3","date":"2026-12-09","name":"ليلى سعد","grade":"الأول","classroom":"ب","status":"absent","notes":"","actor":"وكيل","actorId":"u","updatedAt":"2026-12-09T05:00:00.000Z"}],
     "absenceEvents":[
       {"id":"e1","studentId":"s1","kind":"attendance-notification-opened","notes":"{\"attendanceId\":\"2026-12-10:s1\",\"date\":\"2026-12-10\",\"message\":\"m\"}","actor":"وكيل","createdAt":"2026-12-10T06:00:00.000Z"},
       {"id":"e2","studentId":"s1","kind":"attendance-notification-sent","notes":"{\"attendanceId\":\"2026-12-10:s1\",\"date\":\"2026-12-10\",\"message\":\"m\"}","actor":"وكيل","createdAt":"2026-12-10T06:05:00.000Z"},
       {"id":"e3","studentId":"s3","kind":"attendance-notification-opened","notes":"{\"attendanceId\":\"2026-12-09:s3\",\"date\":\"2026-12-09\",\"message\":\"m\"}","actor":"وكيل","createdAt":"2026-12-09T06:00:00.000Z"},
       {"id":"e4","studentId":"s3","kind":"attendance-notification-sent","notes":"{\"attendanceId\":\"2026-12-01:s3\",\"date\":\"2026-12-01\",\"message\":\"m\"}","actor":"وكيل","createdAt":"2026-12-09T07:00:00.000Z"},
       {"id":"e5","studentId":"s3","kind":"update","notes":"x","actor":"وكيل","createdAt":"2026-12-09T08:00:00.000Z"}],
     "contacts":[],"followups":[],"settings":{"school":"مدرسة النور","deputy":"أ. خالد"},"user":{"name":"وكيل","email":"x@y.z"}}
    """

    // Repeated-absence follow-ups as GET /api/data sends them: two students, one open with WhatsApp opened, one closed.
    val staffFollowUps = """
    {"students":[
       {"id":"s1","name":"سارة أحمد","grade":"الأول","classroom":"أ","guardian":"أحمد","phone":"0501234567","active":1},
       {"id":"s2","name":"منى خالد","grade":"الأول","classroom":"أ","guardian":"","phone":"","active":1}],
     "cases":[],"attendance":[],"attendanceRounds":[],
     "absenceFollowups":[
       {"studentId":"s1","status":"open","totalCount":4,"lastAbsent":"2026-12-10","contactStatus":"opened","notes":"","actor":"وكيل","updatedAt":"2026-12-10T06:00:00.000Z"},
       {"studentId":"s2","status":"done","totalCount":10,"lastAbsent":"2026-11-20","contactStatus":"sent","notes":"تمت المعالجة","actor":"وكيل","updatedAt":"2026-11-21T06:00:00.000Z"}],
     "absenceEvents":[
       {"id":"e1","studentId":"s1","kind":"opened","notes":"فتح رسالة واتساب لمتابعة الغياب؛ الإرسال يتم يدويًا.","actor":"وكيل","createdAt":"2026-12-10T06:00:00.000Z"},
       {"id":"e2","studentId":"s1","kind":"attendance-notification-sent","notes":"{}","actor":"وكيل","createdAt":"2026-12-10T07:00:00.000Z"},
       {"id":"e3","studentId":"s1","kind":"update","notes":"تواصلت مع ولي الأمر","actor":"وكيل","createdAt":"2026-12-10T08:00:00.000Z"}],
     "settings":{"school":"مدرسة النور"},"user":{"name":"وكيل","email":"x@y.z"}}
    """
}

/** One request the test server answered. */
internal class SeenRequest(val method: String, val path: String, val query: String?, val body: String) {
    /** The JSON body of a POST. */
    val json: JsonObject get() = Json.parseToJsonElement(body).jsonObject
}

/**
 * A StaffStore talking to a MockWebServer (the StubProtocol of the iOS tests): `answer` gives (status, body) for each request, and every
 * request is kept in [seen].
 */
internal class StaffStub {
    val server = MockWebServer()
    private val requests = mutableListOf<SeenRequest>()

    /** What the server answers; may be changed between calls. */
    @Volatile
    var answer: (SeenRequest) -> Pair<Int, String> = { 500 to "" }

    val seen: List<SeenRequest> get() = synchronized(requests) { requests.toList() }
    val posts: List<SeenRequest> get() = seen.filter { it.method == "POST" }
    val gets: List<SeenRequest> get() = seen.filter { it.method == "GET" }

    fun start(): StaffStub {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val seen = SeenRequest(
                    method = request.method ?: "GET",
                    path = request.requestUrl?.encodedPath ?: "",
                    query = request.requestUrl?.query,
                    body = request.body.readUtf8(),
                )
                synchronized(requests) { requests.add(seen) }
                val (status, body) = answer(seen)
                return MockResponse().setResponseCode(status).setHeader("Content-Type", "application/json").setBody(body)
            }
        }
        server.start()
        return this
    }

    fun stop() {
        server.shutdown()
    }

    /** A GET gets `get`, a POST gets `post`. */
    fun answers(post: Pair<Int, String>, get: String) {
        answer = { request -> if (request.method == "POST") post else 200 to get }
    }

    fun store(language: AppLanguage = AppLanguage.AR): StaffStore {
        val api = ApiClient(CookieJar.NO_COOKIES, server.url("/"), "https://example.test", OkHttpClient())
        return StaffStore(api, LanguageStore(null, language), null)
    }
}
