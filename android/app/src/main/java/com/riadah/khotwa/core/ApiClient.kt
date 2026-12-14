package com.riadah.khotwa.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.serializer
import okhttp3.Call
import okhttp3.Callback
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** What can go wrong with a call, in the terms the screens care about (APIError on iOS). */
sealed class ApiError : Exception() {
    /** 401: nobody is signed in (or the session ended: password changed, account switched off). */
    object Unauthorized : ApiError() { private fun readResolve(): Any = Unauthorized }
    /** The server refused this person (403): wrong role, or a closed window. */
    data class Refused(val text: String?) : ApiError()
    /** The server said no and told why (400, 404, 409, 429...). The text is the server's own, in Arabic. */
    data class Rejected(val text: String?, val problem: String? = null) : ApiError()
    /** The server is up but could not do it (5xx). */
    object Unavailable : ApiError() { private fun readResolve(): Any = Unavailable }
    /** No connection, timeout, or a certificate problem. */
    object Offline : ApiError() { private fun readResolve(): Any = Offline }
    /** The answer was not what the app expects. */
    object Unreadable : ApiError() { private fun readResolve(): Any = Unreadable }

    /** A sentence for the person, in the language chosen. */
    fun message(lang: LanguageStore): String = when (this) {
        Unauthorized -> lang.t("انتهت الجلسة. سجّل الدخول من جديد.", "Your session ended. Please sign in again.")
        is Refused -> serverText(text, lang)
        is Rejected -> serverText(text, lang)
        Unavailable -> lang.t("الخدمة غير متاحة الآن. حاول بعد قليل.", "The service is not available right now. Try again in a moment.")
        Offline -> lang.t("تعذر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.", "Could not connect. Check your internet and try again.")
        Unreadable -> lang.t("وصلت إجابة غير متوقعة. حدّث التطبيق أو حاول لاحقًا.", "An unexpected answer came back. Update the app or try later.")
    }

    private fun serverText(text: String?, lang: LanguageStore): String {
        if (!text.isNullOrEmpty()) {
            // The server writes its refusals in Arabic: in English the app says the ones it knows in English.
            if (!lang.language.isArabic) ServerMessages.english(text)?.let { return it }
            return text
        }
        return lang.t("لا يمكن إتمام هذا الإجراء.", "This could not be done.")
    }
}

/** The answer the server gives for a refusal: {"error": "...", "problem": "...", "code": "..."}. */
@Serializable
data class ServerProblem(val error: String? = null, val problem: String? = null, val code: String? = null)

/** One file of a multipart form. */
class FormFile(val field: String, val filename: String, val mime: String, val data: ByteArray)

/** A name and value for the address's query (URLQueryItem). */
data class Query(val name: String, val value: String?)

/** The JSON settings every answer and body uses: unknown fields are ignored, absent optional fields stay null, nulls are not sent. */
val KhotwaJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    encodeDefaults = true
    coerceInputValues = true
    isLenient = true
}

/**
 * The one place that talks to the school platform (APIClient.swift). Cookies are the website's own (the HttpOnly session cookie), kept by
 * [PersistentCookieJar] in the app's private storage; the app never reads, copies or stores a password or a token itself.
 */
class ApiClient(
    private val cookies: CookieJar,
    private val baseUrl: HttpUrl = AppConfig.origin.toHttpUrl(),
    private val origin: String = AppConfig.origin,
    client: OkHttpClient? = null,
) {
    val json: Json = KhotwaJson

    private val http: OkHttpClient = client ?: OkHttpClient.Builder()
        .cookieJar(cookies)
        .connectTimeout(25, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .addInterceptor { chain ->
            chain.proceed(
                chain.request().newBuilder()
                    .header("User-Agent", AppConfig.userAgent)
                    .header("X-Khotwa-App", AppConfig.clientHeader)
                    .header("Accept", chain.request().header("Accept") ?: "application/json")
                    .header("Cache-Control", "no-store")
                    .build(),
            )
        }
        .build()

    // MARK: Building and sending

    fun url(path: String, query: List<Query> = emptyList()): HttpUrl {
        val builder = baseUrl.newBuilder().encodedPath(if (path.startsWith("/")) path else "/$path")
        for (item in query) builder.addQueryParameter(item.name, item.value)
        return builder.build()
    }

    fun makeRequest(method: String, path: String, query: List<Query> = emptyList(), body: RequestBody? = null): Request {
        val builder = Request.Builder().url(url(path, query))
        if (body != null) {
            // The site checks where a write comes from; a browser sends this on its own, the app says it.
            builder.header("Origin", origin)
            builder.method(method, body)
        } else {
            builder.method(method, null)
        }
        return builder.build()
    }

    fun jsonBody(text: String): RequestBody = text.toRequestBody("application/json".toMediaType())

    /** The raw answer: status code, body and content type. Errors that are not about the server's answer (no network) are thrown here. */
    suspend fun send(request: Request): RawAnswer = withContext(Dispatchers.IO) {
        try {
            http.newCall(request).await().use { response ->
                RawAnswer(response.code, response.body?.bytes() ?: ByteArray(0), response.header("Content-Type").orEmpty().lowercase())
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: IOException) {
            throw ApiError.Offline
        }
    }

    class RawAnswer(val status: Int, val data: ByteArray, val contentType: String) {
        val text: String get() = data.toString(Charsets.UTF_8)
    }

    /** Turns a status code into either the body or an error. */
    fun check(answer: RawAnswer): ByteArray {
        if (answer.status in 200..299) return answer.data
        val problem = runCatching { json.decodeFromString(ServerProblem.serializer(), answer.text) }.getOrNull()
        throw when (answer.status) {
            401 -> ApiError.Unauthorized
            403 -> ApiError.Refused(problem?.error)
            in 500..599 -> ApiError.Unavailable
            else -> ApiError.Rejected(problem?.error, problem?.problem ?: problem?.code)
        }
    }

    fun <T> decode(serializer: KSerializer<T>, data: ByteArray): T =
        try {
            json.decodeFromString(serializer, data.toString(Charsets.UTF_8))
        } catch (error: Exception) {
            throw ApiError.Unreadable
        }

    // MARK: Calls

    suspend fun <T> get(serializer: KSerializer<T>, path: String, query: List<Query> = emptyList()): T =
        decode(serializer, check(send(makeRequest("GET", path, query))))

    suspend fun <T, B> post(serializer: KSerializer<T>, path: String, bodySerializer: KSerializer<B>, body: B, query: List<Query> = emptyList()): T {
        val text = json.encodeToString(bodySerializer, body)
        return decode(serializer, check(send(makeRequest("POST", path, query, jsonBody(text)))))
    }

    /** A form with one file (a transfer receipt): multipart, as a browser would send it. */
    suspend fun <T> postForm(serializer: KSerializer<T>, path: String, fields: Map<String, String>, file: FormFile): T {
        val form = MultipartBody.Builder().setType(MultipartBody.FORM)
        for ((name, value) in fields.toSortedMap()) form.addFormDataPart(name, value)
        form.addFormDataPart(file.field, file.filename, file.data.toRequestBody(file.mime.toMediaType()))
        return decode(serializer, check(send(makeRequest("POST", path, body = form.build()))))
    }

    /** A file the server hands over as it is (a receipt picture or PDF, a CSV): the bytes and the type the server named. */
    suspend fun download(path: String, query: List<Query> = emptyList()): Pair<ByteArray, String> {
        val answer = send(makeRequest("GET", path, query).newBuilder().header("Accept", "*/*").build())
        return check(answer) to answer.contentType
    }

    /** The website's own sign-out address: it ends the session on the server. Failure to reach it is not an error for the person. */
    suspend fun endSession() {
        runCatching { send(makeRequest("GET", "/logout")) }
        forgetCookies()
    }

    fun forgetCookies() {
        (cookies as? PersistentCookieJar)?.clear()
    }
}

/** `api.get<T>(path)` with the type's own serializer. */
suspend inline fun <reified T> ApiClient.get(path: String, query: List<Query> = emptyList()): T = get(serializer<T>(), path, query)

/** `api.post<T, B>(path, body)` with both types' own serializers. */
suspend inline fun <reified T, reified B> ApiClient.post(path: String, body: B, query: List<Query> = emptyList()): T =
    post(serializer<T>(), path, serializer<B>(), body, query)

suspend inline fun <reified T> ApiClient.postForm(path: String, fields: Map<String, String>, file: FormFile): T =
    postForm(serializer<T>(), path, fields, file)

private suspend fun Call.await(): Response = suspendCancellableCoroutine { continuation ->
    enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) = continuation.resume(response)
        override fun onFailure(call: Call, e: IOException) {
            if (!continuation.isCancelled) continuation.resumeWithException(e)
        }
    })
    continuation.invokeOnCancellation { runCatching { cancel() } }
}
