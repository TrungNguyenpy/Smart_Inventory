package com.smartinventory.support

import java.io.ByteArrayOutputStream
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.util.UUID

private val uploadClient: HttpClient = HttpClient.newHttpClient()

/** POST multipart/form-data: một file CSV (UTF-8) kèm các trường chữ, dùng cho API import. */
fun uploadCsv(port: Int, path: String, csv: String, token: String, fields: Map<String, String> = emptyMap()): HttpResponse<String> {
    val boundary = "si" + UUID.randomUUID().toString().replace("-", "")
    val body = ByteArrayOutputStream()
    fun text(s: String) = body.write(s.toByteArray(Charsets.UTF_8))
    fields.forEach { (k, v) -> text("--$boundary\r\nContent-Disposition: form-data; name=\"$k\"\r\n\r\n$v\r\n") }
    text("--$boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.csv\"\r\nContent-Type: text/csv\r\n\r\n")
    text(csv)
    text("\r\n--$boundary--\r\n")
    val request = HttpRequest.newBuilder(URI.create("http://localhost:$port$path"))
        .header("Content-Type", "multipart/form-data; boundary=$boundary")
        .header("Authorization", "Bearer $token")
        .POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()))
        .build()
    return uploadClient.send(request, HttpResponse.BodyHandlers.ofString())
}
