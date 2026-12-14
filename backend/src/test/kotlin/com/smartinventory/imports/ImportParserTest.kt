package com.smartinventory.imports

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import java.math.BigDecimal
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Đọc CSV và hai loại file import (3.5.4b): thuần, không cần database. */
class ImportParserTest {
    private fun bytes(s: String) = s.toByteArray(Charsets.UTF_8)

    private fun fileError(block: () -> Unit): String {
        val e = try {
            block()
            null
        } catch (e: ApiException) {
            e
        }
        assertEquals("VALIDATION_FAILED", e?.code)
        assertEquals("file", e!!.violations.single().field)
        return e.violations.single().message
    }

    private fun fields(findings: List<Finding>) = findings.map { it.error.row to it.error.field }

    @Test
    fun `BOM dau cham phay va dong trong giu so dong nhu Excel`() {
        val rows = ImportParser.openings(bytes("﻿skuCode;unitCode;quantity\r\nA1;ml;1.5\r\n;;\r\nB2;thung;3\r\n"))
        assertEquals(listOf(2, 4), rows.map { it.row })
        assertEquals("A1", rows[0].skuCode)
        assertEquals(BigDecimal("1.5"), rows[0].quantity)
    }

    @Test
    fun `dau phay dau nhay va xuong dong trong o`() {
        val records = CsvReader.parse("a,b,c\n\"x, y\",\"noi \"\"A\"\"\",\"dong 1\ndong 2\"\n1,2,3\n")
        assertEquals(3, records.size)
        assertEquals(listOf("x, y", "noi \"A\"", "dong 1\ndong 2"), records[1].fields)
        assertEquals(3, records[2].row)
    }

    private fun unicodeText(s: String, bigEndian: Boolean = false): ByteArray =
        if (bigEndian) byteArrayOf(0xFE.toByte(), 0xFF.toByte()) + s.toByteArray(Charsets.UTF_16BE)
        else byteArrayOf(0xFF.toByte(), 0xFE.toByte()) + s.toByteArray(Charsets.UTF_16LE)

    @Test
    fun `Unicode Text cua Excel (UTF-16 co BOM, phan cach tab) giu dung tieng Viet`() {
        val text = "code\tname\tbaseUnit\ttrackExpiry\r\nA1\t\"Đường, mía\"\tg\tFALSE\r\nB2\tSữa tươi (loại 1)\tml\tTRUE\r\n"
        for (bigEndian in listOf(false, true)) {
            val rows = ImportParser.catalog(unicodeText(text, bigEndian))
            assertEquals(listOf("Đường, mía", "Sữa tươi (loại 1)"), rows.map { it.name })
            assertEquals(listOf(2, 3), rows.map { it.row })
            assertTrue(rows.all { it.findings.isEmpty() })
        }
    }

    @Test
    fun `UTF-16 hong bi tu choi va tab trong o khong doi dau phan cach cua file phay`() {
        val broken = unicodeText("skuCode\tunitCode") + byteArrayOf(0x41)
        assertTrue(fileError { ImportParser.openings(broken) }.contains("UTF-8"))
        val records = CsvReader.parse("a,b,c\n1\t2,3,4\n")
        assertEquals(listOf("1\t2", "3", "4"), records[1].fields)
    }

    @Test
    fun `file hong bi tu choi ca file`() {
        assertTrue(fileError { ImportParser.openings(bytes("skuCode,unitCode,quantity\n\"A1,ml,1\n")) }.contains("thiếu dấu nháy"))
        assertTrue(fileError { ImportParser.openings(bytes("skuCode,unitCode,quantity\n\"A1\"x,ml,1\n")) }.contains("sau dấu nháy"))
        assertTrue(fileError { ImportParser.openings(byteArrayOf(0x73, 0xC3.toByte(), 0x28)) }.contains("UTF-8"))
        assertTrue(fileError { ImportParser.openings("skuCode".toByteArray(Charsets.UTF_16LE)) }.contains("UTF-8"))
        assertTrue(fileError { ImportParser.openings(bytes("skuCode,unitCode,quantity\n")) }.contains("không có dòng dữ liệu"))
        assertTrue(fileError { ImportParser.openings(bytes("\nskuCode,unitCode,quantity\nA1,ml,1\n")) }.contains("tiêu đề"))
    }

    @Test
    fun `cot la cot lap hoac thieu cot bat buoc thi tu choi ca file`() {
        assertTrue(fileError { ImportParser.openings(bytes("skuCode,unitCode,quantity,ghiChu\nA1,ml,1,x\n")) }.contains("cột lạ: ghiChu"))
        assertTrue(fileError { ImportParser.openings(bytes("skuCode,unitCode,quantity,SKUCODE\nA1,ml,1,x\n")) }.contains("cột bị lặp"))
        assertTrue(fileError { ImportParser.openings(bytes("skuCode,quantity\nA1,1\n")) }.contains("thiếu cột bắt buộc: unitCode"))
    }

    @Test
    fun `cot trong o cuoi duoc bo qua neu khong co du lieu`() {
        assertTrue(ImportParser.openings(bytes("skuCode,unitCode,quantity,,\nA1,ml,1,,\n")).single().findings.isEmpty())
        val row = ImportParser.openings(bytes("skuCode,unitCode,quantity,,\nA1,ml,1,thua,\n")).single()
        assertEquals(listOf(2 to "file"), fields(row.findings))
    }

    @Test
    fun `gioi han so dong`() {
        val header = "skuCode,unitCode,quantity\n"
        assertEquals(200, ImportParser.openings(bytes(header + "A1,ml,1\n".repeat(200))).size)
        assertTrue(fileError { ImportParser.openings(bytes(header + "A1,ml,1\n".repeat(201))) }.contains("tối đa 200"))
        val sku = "code,name,baseUnit,trackExpiry\n"
        assertEquals(500, ImportParser.catalog(bytes(sku + "A1,x,ml,true\n".repeat(500))).size)
        assertTrue(fileError { ImportParser.catalog(bytes(sku + "A1,x,ml,true\n".repeat(501))) }.contains("tối đa 500"))
    }

    @Test
    fun `o cong thuc la loi dong`() {
        val row = ImportParser.catalog(bytes("code,name,category,baseUnit,trackExpiry,supplierName,unit1Code,unit1Factor\n+A1,=1+1,@x,ml,true,-ncc,=u,10\n")).single()
        assertEquals(listOf("code", "name", "category", "supplierName", "unit1Code"), row.findings.map { it.error.field })
        val opening = ImportParser.openings(bytes("skuCode,unitCode,quantity,lotCode\n=A1,@ml,1,+L\n")).single()
        assertEquals(listOf("skuCode", "unitCode", "lotCode", "lotCode"), opening.findings.map { it.error.field })
    }

    @Test
    fun `so ngay va true false theo F4 va G3`() {
        val ok = ImportParser.openings(bytes("skuCode,unitCode,quantity,expiryDate,unitCost\nA1,ml,0.5,31/12/2027,12.5\nA1,ml,1,2028-02-29,\n"))
        assertEquals(LocalDate.of(2027, 12, 31), ok[0].expiryDate)
        assertEquals(LocalDate.of(2028, 2, 29), ok[1].expiryDate)
        assertNull(ok[1].unitCost)

        val bad = ImportParser.openings(
            bytes("skuCode;unitCode;quantity;expiryDate;unitCost\nA1;ml;1,5;31/02/2027;-1\nA1;ml;0;1/2/2027;1e3\nA1;;-2;2027-13-01;\n"),
        )
        assertEquals(listOf("quantity", "unitCost", "expiryDate"), bad[0].findings.map { it.error.field })
        assertEquals(listOf("quantity", "unitCost", "expiryDate"), bad[1].findings.map { it.error.field })
        assertEquals(listOf("unitCode", "quantity", "expiryDate"), bad[2].findings.map { it.error.field })

        val sku = ImportParser.catalog(bytes("code,name,baseUnit,trackExpiry,minStock,leadTimeDays,unit1Code\nA1,x,ml,TRUE,1.000,abc,thung\nA2,y,g,co,5,2,\n"))
        assertEquals(true, sku[0].trackExpiry)
        assertEquals(listOf("minStock", "leadTimeDays", "unit1Factor"), sku[0].findings.map { it.error.field })
        assertNull(sku[1].trackExpiry)
        assertEquals(listOf("trackExpiry"), sku[1].findings.map { it.error.field })
    }

    @Test
    fun `chi xung dot thi 409 con lai 422 va giu loi dau moi cot`() {
        fun finding(row: Int, field: String, conflict: Boolean, message: String = "m") = Finding(ImportError(row, field, message), conflict)
        val tidy = ImportProblems.tidy(listOf(finding(3, "code", true), finding(2, "name", false, "dau"), finding(2, "name", false, "sau")))
        assertEquals(listOf(2 to "name", 3 to "code"), fields(tidy))
        assertEquals("dau", tidy[0].error.message)
        assertEquals("SKU_CODE_TAKEN", ImportProblems.rejected(listOf(finding(2, "code", true)), "SKU_CODE_TAKEN", "t").code)
        assertEquals("VALIDATION_FAILED", ImportProblems.rejected(tidy, "SKU_CODE_TAKEN", "t").code)
    }
}
