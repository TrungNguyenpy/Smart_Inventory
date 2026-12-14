package com.smartinventory.imports

import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import com.smartinventory.inventory.InboundLineRequest
import com.smartinventory.inventory.InboundRequest
import com.smartinventory.inventory.InboundRequestParser
import com.smartinventory.inventory.InboundService
import com.smartinventory.inventory.InboundType
import com.smartinventory.security.AuthenticatedUser
import org.springframework.stereotype.Service

class OpeningImportOutcome(val result: ImportResult, val replayed: Boolean)

/**
 * Import tồn đầu: một file = một phiếu OPENING, ghi qua [InboundService] (idempotency theo requestId, sổ cái, audit như API thường).
 * Lớp này không được có @Transactional: InboundService tự mở transaction và retry deadlock.
 */
@Service
class OpeningImportService(private val checker: OpeningImportChecker, private val inbound: InboundService) {

    fun preview(actor: AuthenticatedUser, file: ByteArray, occurredAt: String?): ImportResult {
        val violations = ArrayList<FieldViolation>()
        val at = InboundRequestParser.parseOccurredAt(occurredAt, violations)
        if (violations.isNotEmpty()) throw Problems.validation(violations)
        val rows = ImportParser.openings(file)
        val errors = checker.check(rows, at, actor.role).findings.map { it.error }
        return ImportResult(rows.size, errors.isEmpty(), errors, 0, null)
    }

    fun commit(actor: AuthenticatedUser, file: ByteArray, requestId: String?, occurredAt: String?, note: String?): OpeningImportOutcome {
        val violations = ArrayList<FieldViolation>()
        val at = InboundRequestParser.parseOccurredAt(occurredAt, violations)
        if (violations.isNotEmpty()) throw Problems.validation(violations)
        val rows = ImportParser.openings(file)

        // Lượt đọc trước chỉ để đổi mã thành id. Lỗi nghiệp vụ (đã có tồn đầu, hết hạn...) KHÔNG chặn ở đây, vì gửi lại cùng
        // requestId phải trả phiếu đã ghi; chúng được kiểm trong transaction ghi, sau bước idempotency.
        val before = checker.check(rows, at, actor.role)
        if (before.unknownCodes || rows.any { it.findings.isNotEmpty() }) throw reject(before.findings)

        val request = InboundRequest().also { req ->
            req.requestId = requestId
            req.occurredAt = occurredAt
            req.note = note
            req.lines = rows.map { r ->
                val target = checkNotNull(before.targets[r.row])
                InboundLineRequest().also {
                    it.skuId = target.skuId
                    it.unitId = target.unitId
                    it.enteredQty = r.quantity
                    it.lotCode = r.lotCode
                    it.expiryDate = r.expiryDate?.toString()
                    it.unitCost = r.unitCost
                }
            }
        }
        val outcome = inbound.submitChecked(actor, InboundType.OPENING, request) { command, role ->
            val locked = checker.checkLocked(rows, command.occurredAt, role)
            if (locked.findings.isNotEmpty()) throw reject(locked.findings)
        }
        return OpeningImportOutcome(ImportResult(rows.size, true, emptyList(), rows.size, outcome.document.id), outcome.replayed)
    }

    private fun reject(findings: List<Finding>) = ImportProblems.rejected(findings, "OPENING_EXISTS", "SKU đã có tồn đầu")
}
