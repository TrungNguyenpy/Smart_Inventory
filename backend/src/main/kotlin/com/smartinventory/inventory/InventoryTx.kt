package com.smartinventory.inventory

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.stereotype.Component
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate

/** Mỗi lần gọi mở một transaction mới (mặc định READ COMMITTED, đúng thiết kế database). Commit khi xong, rollback khi ném ngoại lệ. */
@Component
class InventoryTx(transactionManager: PlatformTransactionManager) : TxRunner {
    private val template = TransactionTemplate(transactionManager)

    override fun <T> inNewTransaction(block: () -> T): T = template.execute { block() }
}

@Configuration
class InventoryConfig {
    @Bean
    fun deadlockRetry(tx: InventoryTx): DeadlockRetry = DeadlockRetry(tx)
}
