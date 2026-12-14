package com.smartinventory.imports

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets

/** Một bản ghi CSV. [row] đánh số như Excel: bản ghi đầu (tiêu đề) là 1; ô nhiều dòng trong dấu nháy vẫn là một dòng. */
class CsvRecord(val row: Int, val fields: List<String>) {
    fun isBlank(): Boolean = fields.all { it.isBlank() }
}

/** File không đọc được thành CSV (không phải lỗi của một dòng dữ liệu cụ thể). */
class CsvFormatException(message: String) : RuntimeException(message)

/**
 * Đọc CSV theo F3 và H4: UTF-8 (có hoặc không BOM) hoặc UTF-16 CÓ BOM ("Unicode Text" của Excel, cho bản Excel không có
 * "CSV UTF-8"); dấu phân cách `,`, `;` hoặc tab tự nhận theo dòng tiêu đề, dấu nháy kép kiểu RFC 4180
 * (`""` là một dấu nháy; dấu phân cách và xuống dòng được phép nằm trong ô có nháy). Lớp thuần, không phụ thuộc Spring.
 */
object CsvReader {
    fun decode(bytes: ByteArray): String {
        val decoder = charsetOf(bytes).newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
        val text = try {
            decoder.decode(ByteBuffer.wrap(bytes)).toString()
        } catch (e: CharacterCodingException) {
            throw CsvFormatException("file phải là UTF-8 hoặc Unicode Text (trong Excel chọn kiểu lưu \"CSV UTF-8\" hoặc \"Unicode Text\")")
        }
        if (text.indexOf('\u0000') >= 0) throw CsvFormatException("file không phải văn bản CSV UTF-8")
        return text.removePrefix("﻿")
    }

    /** UTF-16 chỉ được nhận khi có BOM (FF FE hoặc FE FF); mọi trường hợp khác đọc nghiêm ngặt là UTF-8. */
    private fun charsetOf(bytes: ByteArray): Charset {
        if (bytes.size >= 2) {
            val first = bytes[0].toInt() and 0xFF
            val second = bytes[1].toInt() and 0xFF
            if (first == 0xFF && second == 0xFE) return StandardCharsets.UTF_16LE
            if (first == 0xFE && second == 0xFF) return StandardCharsets.UTF_16BE
        }
        return StandardCharsets.UTF_8
    }

    /** Đếm `,`, `;` và tab ngoài dấu nháy trên bản ghi đầu; chọn dấu xuất hiện nhiều nhất, không có dấu nào (một cột) thì dùng `,`. */
    fun detectDelimiter(text: String): Char {
        var quoted = false
        var commas = 0
        var semicolons = 0
        var tabs = 0
        for (c in text) {
            if (c == '"') {
                quoted = !quoted
            } else if (!quoted) {
                if (c == '\r' || c == '\n') break
                if (c == ',') commas++
                if (c == ';') semicolons++
                if (c == '\t') tabs++
            }
        }
        return when {
            tabs > commas && tabs > semicolons -> '\t'
            semicolons > commas -> ';'
            else -> ','
        }
    }

    fun parse(text: String): List<CsvRecord> {
        val delimiter = detectDelimiter(text)
        val out = ArrayList<CsvRecord>()
        var fields = ArrayList<String>()
        val cell = StringBuilder()
        var row = 1
        var i = 0
        val n = text.length
        var quoted = false // đang ở trong ô có nháy
        var closed = false // ô có nháy đã đóng, chỉ còn được gặp dấu phân cách hoặc xuống dòng

        fun endCell() {
            fields.add(cell.toString())
            cell.setLength(0)
            closed = false
        }

        fun endRecord() {
            endCell()
            out.add(CsvRecord(row, fields))
            fields = ArrayList()
            row++
        }

        while (i < n) {
            val c = text[i]
            if (quoted) {
                if (c != '"') {
                    cell.append(c)
                } else if (i + 1 < n && text[i + 1] == '"') {
                    cell.append('"')
                    i++
                } else {
                    quoted = false
                    closed = true
                }
            } else if (c == delimiter) {
                endCell()
            } else if (c == '\r' || c == '\n') {
                if (c == '\r' && i + 1 < n && text[i + 1] == '\n') i++
                endRecord()
            } else if (closed) {
                // Excel cho phép khoảng trắng thừa sau dấu nháy đóng; ký tự khác là file hỏng.
                if (!c.isWhitespace()) throw CsvFormatException("dòng $row: có ký tự sau dấu nháy đóng")
            } else if (c == '"' && cell.isBlank()) {
                cell.setLength(0)
                quoted = true
            } else {
                cell.append(c)
            }
            i++
        }
        if (quoted) throw CsvFormatException("dòng $row: thiếu dấu nháy đóng")
        if (cell.isNotEmpty() || closed || fields.isNotEmpty()) endRecord()
        return out
    }
}
