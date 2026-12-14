package com.smartinventory.imports

import com.smartinventory.error.ApiException
import com.smartinventory.security.AuthenticatedUser
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.multipart.MultipartFile
import java.net.URI

/**
 * Import CSV (3.5.4b), chỉ OWNER và MANAGER (SecurityConfig). Upload multipart, trường `file`, tối đa 1 MB.
 * `preview` không ghi gì và trả 200 kèm lỗi theo dòng; ghi thật có lỗi thì 409/422 và không ghi gì.
 */
@RestController
@RequestMapping("/api/imports")
class ImportController(private val catalog: CatalogImportService, private val openings: OpeningImportService) {

    @PostMapping("/skus/preview", consumes = [MediaType.MULTIPART_FORM_DATA_VALUE])
    fun previewSkus(@RequestParam(name = "file", required = false) file: MultipartFile?): ImportResult = catalog.preview(read(file))

    @PostMapping("/skus", consumes = [MediaType.MULTIPART_FORM_DATA_VALUE])
    fun importSkus(
        @RequestParam(name = "file", required = false) file: MultipartFile?,
        authentication: Authentication,
    ): ResponseEntity<ImportResult> = ResponseEntity.status(HttpStatus.CREATED).body(catalog.commit(actor(authentication), read(file)))

    @PostMapping("/openings/preview", consumes = [MediaType.MULTIPART_FORM_DATA_VALUE])
    fun previewOpenings(
        @RequestParam(name = "file", required = false) file: MultipartFile?,
        @RequestParam(name = "occurredAt", required = false) occurredAt: String?,
        authentication: Authentication,
    ): ImportResult = openings.preview(actor(authentication), read(file), occurredAt?.ifBlank { null })

    @PostMapping("/openings", consumes = [MediaType.MULTIPART_FORM_DATA_VALUE])
    fun importOpenings(
        @RequestParam(name = "file", required = false) file: MultipartFile?,
        @RequestParam(name = "requestId", required = false) requestId: String?,
        @RequestParam(name = "occurredAt", required = false) occurredAt: String?,
        @RequestParam(name = "note", required = false) note: String?,
        authentication: Authentication,
    ): ResponseEntity<ImportResult> {
        val outcome = openings.commit(actor(authentication), read(file), requestId, occurredAt?.ifBlank { null }, note)
        if (outcome.replayed) return ResponseEntity.ok().header("Idempotent-Replayed", "true").body(outcome.result)
        return ResponseEntity.status(HttpStatus.CREATED).location(URI.create("/api/documents/${outcome.result.documentId}")).body(outcome.result)
    }

    private fun read(file: MultipartFile?): ByteArray {
        if (file == null || file.isEmpty) throw ImportParser.fileError("bắt buộc, không được rỗng")
        if (file.size > ImportParser.MAX_BYTES) {
            throw ApiException(HttpStatus.CONTENT_TOO_LARGE, "FILE_TOO_LARGE", "File quá lớn", "File tối đa 1 MB.")
        }
        return file.bytes
    }

    private fun actor(authentication: Authentication) = authentication.principal as AuthenticatedUser
}
