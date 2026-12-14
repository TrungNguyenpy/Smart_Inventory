package com.smartinventory.imports

import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import com.smartinventory.inventory.InboundRequestParser
import com.smartinventory.inventory.QuantityMath
import java.math.BigDecimal
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.format.ResolverStyle
import java.util.Locale

/** Một dòng dữ liệu đã tách theo tên cột; ô thiếu hoặc cột không có đều là chuỗi rỗng (đã cắt khoảng trắng). */
class SheetRow(val row: Int, private val values: Map<String, String>) {
    operator fun get(column: String): String = values[column].orEmpty()
}

class Sheet(val rows: List<SheetRow>, val findings: List<Finding>)

class UnitSpec(val codeColumn: String, val factorColumn: String, val code: String, val factor: Long?)

/** Dòng danh mục đã đọc. Trường số là null khi ô trống hoặc sai dạng (ô sai dạng đã có lỗi trong [findings]). */
class CatalogRow(
    val row: Int,
    val code: String,
    val name: String,
    val category: String?,
    val baseUnit: String,
    val trackExpiry: Boolean?,
    val minStock: Long?,
    val supplierName: String?,
    val leadTimeDays: Int?,
    val reviewDays: Int?,
    val safetyDays: Int?,
    val expiryWarnDays: Int?,
    val shelfLifeDays: Int?,
    val manualDailyUsage: BigDecimal?,
    val orderPackQty: Long?,
    val moqQty: Long?,
    val units: List<UnitSpec>,
    val findings: List<Finding>,
)

/** Dòng tồn đầu đã đọc. [quantity] null khi thiếu hoặc sai dạng (đã có lỗi trong [findings]). */
class OpeningRow(
    val row: Int,
    val skuCode: String,
    val unitCode: String,
    val quantity: BigDecimal?,
    val lotCode: String?,
    val expiryDate: LocalDate?,
    val unitCost: BigDecimal?,
    val findings: List<Finding>,
)

/**
 * Đọc hai loại file import (F3-F7, G2, G3). Chỉ kiểm tra hình thức, không chạm database.
 * Lỗi của cả file (không đọc được, tiêu đề sai, quá số dòng) ném 422 VALIDATION_FAILED với trường `file`.
 */
object ImportParser {
    const val MAX_BYTES = 1024 * 1024
    const val MAX_SKU_ROWS = 500
    const val MAX_OPENING_ROWS = 200

    val SKU_COLUMNS = listOf(
        "code", "name", "category", "baseUnit", "trackExpiry", "minStock", "supplierName", "leadTimeDays", "reviewDays", "safetyDays",
        "expiryWarnDays", "shelfLifeDays", "manualDailyUsage", "orderPackQty", "moqQty", "unit1Code", "unit1Factor", "unit2Code", "unit2Factor",
    )
    val SKU_REQUIRED = listOf("code", "name", "baseUnit", "trackExpiry")
    val OPENING_COLUMNS = listOf("skuCode", "unitCode", "quantity", "lotCode", "expiryDate", "unitCost")
    val OPENING_REQUIRED = listOf("skuCode", "unitCode", "quantity")

    private val FORMULA_START = charArrayOf('=', '+', '-', '@')
    private val INTEGER = Regex("^-?\\d{1,30}$")
    private val DECIMAL = Regex("^-?\\d{1,30}(\\.\\d{1,30})?$")
    private val ISO_DATE = Regex("^\\d{4}-\\d{2}-\\d{2}$")
    private val VN_DATE = Regex("^\\d{2}/\\d{2}/\\d{4}$")
    private val VN_FORMAT = DateTimeFormatter.ofPattern("dd/MM/uuuu", Locale.ROOT).withResolverStyle(ResolverStyle.STRICT)

    fun sheet(bytes: ByteArray, columns: List<String>, required: List<String>, maxRows: Int): Sheet {
        val records = try {
            CsvReader.parse(CsvReader.decode(bytes))
        } catch (e: CsvFormatException) {
            throw fileError(e.message.orEmpty())
        }
        val header = records.firstOrNull()
        if (header == null || header.isBlank()) throw fileError("dòng đầu tiên phải là dòng tiêu đề")

        // Tên cột khớp không phân biệt hoa thường. Excel hay thêm cột trống ở cuối: bỏ qua nếu cả cột không có dữ liệu.
        val canonical = columns.associateBy { it.lowercase(Locale.ROOT) }
        val names = header.fields.map { it.trim() }
        val used = names.indexOfLast { it.isNotEmpty() } + 1
        val mapped = ArrayList<String>(used)
        val problems = ArrayList<String>()
        names.take(used).forEachIndexed { i, n ->
            val column = canonical[n.lowercase(Locale.ROOT)]
            when {
                column == null -> problems.add(if (n.isEmpty()) "cột ${i + 1} không có tên" else "cột lạ: ${n.take(40)}")
                column in mapped -> problems.add("cột bị lặp: $column")
            }
            mapped.add(column ?: "")
        }
        required.filter { it !in mapped }.forEach { problems.add("thiếu cột bắt buộc: $it") }
        if (problems.isNotEmpty()) throw fileError(problems.joinToString("; "))

        val data = records.drop(1).filter { !it.isBlank() }
        if (data.isEmpty()) throw fileError("file không có dòng dữ liệu")
        if (data.size > maxRows) throw fileError("tối đa $maxRows dòng dữ liệu, file có ${data.size} dòng")

        val findings = ArrayList<Finding>()
        val rows = data.map { r ->
            if (r.fields.drop(used).any { it.isNotBlank() }) {
                findings.add(Finding(ImportError(r.row, "file", "dòng có nhiều ô dữ liệu hơn số cột ở tiêu đề")))
            }
            SheetRow(r.row, mapped.indices.associate { mapped[it] to r.fields.getOrElse(it) { "" }.trim() })
        }
        return Sheet(rows, findings)
    }

    fun catalog(bytes: ByteArray): List<CatalogRow> {
        val sheet = sheet(bytes, SKU_COLUMNS, SKU_REQUIRED, MAX_SKU_ROWS)
        val extra = sheet.findings.groupBy { it.error.row }
        return sheet.rows.map { r ->
            val f = Cells(r)
            val code = f.text("code")
            val name = f.text("name")
            val category = f.text("category").ifEmpty { null }
            val baseUnit = r["baseUnit"]
            val trackExpiry = f.bool("trackExpiry")
            val minStock = f.long("minStock")
            val supplierName = f.text("supplierName").ifEmpty { null }
            val leadTimeDays = f.int("leadTimeDays")
            val reviewDays = f.int("reviewDays")
            val safetyDays = f.int("safetyDays")
            val expiryWarnDays = f.int("expiryWarnDays")
            val shelfLifeDays = f.int("shelfLifeDays")
            val manualDailyUsage = f.decimal("manualDailyUsage")
            val orderPackQty = f.long("orderPackQty")
            val moqQty = f.long("moqQty")
            val units = ArrayList<UnitSpec>()
            for (n in 1..2) {
                val codeColumn = "unit${n}Code"
                val factorColumn = "unit${n}Factor"
                val unitCode = f.text(codeColumn)
                val hasFactor = r[factorColumn].isNotEmpty()
                val factor = f.long(factorColumn)
                if (unitCode.isEmpty() && !hasFactor) continue
                if (unitCode.isEmpty()) f.fail(codeColumn, "bắt buộc khi có $factorColumn")
                if (!hasFactor) f.fail(factorColumn, "bắt buộc khi có $codeColumn")
                units.add(UnitSpec(codeColumn, factorColumn, unitCode, factor))
            }
            CatalogRow(
                r.row, code, name, category, baseUnit, trackExpiry, minStock, supplierName, leadTimeDays, reviewDays, safetyDays,
                expiryWarnDays, shelfLifeDays, manualDailyUsage, orderPackQty, moqQty, units, extra[r.row].orEmpty() + f.findings,
            )
        }
    }

    fun openings(bytes: ByteArray): List<OpeningRow> {
        val sheet = sheet(bytes, OPENING_COLUMNS, OPENING_REQUIRED, MAX_OPENING_ROWS)
        val extra = sheet.findings.groupBy { it.error.row }
        return sheet.rows.map { r ->
            val f = Cells(r)
            val skuCode = f.text("skuCode")
            if (skuCode.isEmpty()) f.fail("skuCode", "bắt buộc")
            val unitCode = f.text("unitCode")
            if (unitCode.isEmpty()) f.fail("unitCode", "bắt buộc, không tự hiểu là đơn vị gốc")

            var quantity: BigDecimal? = null
            if (r["quantity"].isEmpty()) {
                f.fail("quantity", "bắt buộc")
            } else {
                val q = f.decimal("quantity")
                if (q != null) {
                    val problem = if (q.signum() <= 0) "phải lớn hơn 0" else QuantityMath.precisionProblem(q)
                    if (problem == null) quantity = q else f.fail("quantity", problem)
                }
            }

            val lotCode = f.text("lotCode").ifEmpty { null }
            if (lotCode != null && !InboundRequestParser.isValidLotCode(lotCode)) {
                f.fail("lotCode", "1-${InboundRequestParser.MAX_LOT_CODE} ký tự chữ, số, '.', '_', '/', '-', khoảng trắng; bắt đầu bằng chữ hoặc số")
            }

            val cost = f.decimal("unitCost")
            if (cost != null) {
                val problem = if (cost.signum() < 0) "phải >= 0" else QuantityMath.precisionProblem(cost)
                if (problem != null) f.fail("unitCost", problem)
            }
            val expiry = f.date("expiryDate")
            OpeningRow(r.row, skuCode, unitCode, quantity, lotCode, expiry, cost, extra[r.row].orEmpty() + f.findings)
        }
    }

    fun fileError(message: String) = Problems.validation(listOf(FieldViolation("file", message)))

    /** Đọc từng ô của một dòng, gom lỗi theo tên cột. */
    private class Cells(private val r: SheetRow) {
        val findings = ArrayList<Finding>()

        fun fail(column: String, message: String) {
            findings.add(Finding(ImportError(r.row, column, message)))
        }

        /** Ô chữ (F6): bắt đầu bằng = + - @ là lỗi, tránh công thức khi file được mở lại bằng bảng tính. */
        fun text(column: String): String {
            val v = r[column]
            if (v.isNotEmpty() && v[0] in FORMULA_START) fail(column, "ô chữ không được bắt đầu bằng = + - @")
            return v
        }

        fun bool(column: String): Boolean? {
            val v = r[column]
            if (v.isEmpty()) return null
            if (v.equals("true", ignoreCase = true)) return true
            if (v.equals("false", ignoreCase = true)) return false
            fail(column, "phải là true hoặc false")
            return null
        }

        fun long(column: String): Long? {
            val v = r[column]
            if (v.isEmpty()) return null
            val n = if (INTEGER.matches(v)) v.toLongOrNull() else null
            if (n == null) fail(column, "phải là số nguyên (đơn vị gốc, không dấu phân cách nghìn)")
            return n
        }

        fun int(column: String): Int? {
            val v = r[column]
            if (v.isEmpty()) return null
            val n = if (INTEGER.matches(v)) v.toIntOrNull() else null
            if (n == null) fail(column, "phải là số nguyên")
            return n
        }

        /** Số thập phân chỉ dùng dấu chấm (F4). */
        fun decimal(column: String): BigDecimal? {
            val v = r[column]
            if (v.isEmpty()) return null
            if (!DECIMAL.matches(v)) {
                fail(column, "phải là số, dấu thập phân là dấu chấm, không dấu phân cách nghìn")
                return null
            }
            return BigDecimal(v)
        }

        /** `yyyy-MM-dd` hoặc `dd/MM/yyyy` (F4); ngày không tồn tại là lỗi. */
        fun date(column: String): LocalDate? {
            val v = r[column]
            if (v.isEmpty()) return null
            try {
                if (ISO_DATE.matches(v)) return LocalDate.parse(v)
                if (VN_DATE.matches(v)) return LocalDate.parse(v, VN_FORMAT)
            } catch (e: DateTimeParseException) {
                // rơi xuống lỗi chung bên dưới
            }
            fail(column, "phải là ngày có thật dạng yyyy-MM-dd hoặc dd/MM/yyyy")
            return null
        }
    }
}
