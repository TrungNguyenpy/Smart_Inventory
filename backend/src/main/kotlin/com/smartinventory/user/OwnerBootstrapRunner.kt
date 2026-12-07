package com.smartinventory.user

import org.slf4j.LoggerFactory
import org.springframework.boot.ApplicationArguments
import org.springframework.boot.ApplicationRunner
import org.springframework.stereotype.Component

/** Chạy sau khi Flyway và Hibernate đã sẵn sàng (ApplicationRunner). Lỗi cấu hình khi DB trống làm ứng dụng dừng khởi động. */
@Component
class OwnerBootstrapRunner(
    private val service: OwnerBootstrapService,
    private val props: BootstrapProperties,
) : ApplicationRunner {
    private val log = LoggerFactory.getLogger(OwnerBootstrapRunner::class.java)

    override fun run(args: ApplicationArguments) {
        when (service.bootstrapIfEmpty(props.owner)) {
            OwnerBootstrapService.Result.CREATED ->
                log.info("Đã tạo tài khoản OWNER đầu tiên từ cấu hình bootstrap. Hãy xóa các biến SI_BOOTSTRAP_OWNER_* khỏi môi trường và .env.local.")
            OwnerBootstrapService.Result.SKIPPED_USERS_EXIST ->
                if (props.owner.username.isNotBlank() || props.owner.password.isNotEmpty()) {
                    log.warn("Cơ sở dữ liệu đã có người dùng nên cấu hình bootstrap bị bỏ qua (không đổi mật khẩu nào). Hãy xóa các biến SI_BOOTSTRAP_OWNER_* khỏi môi trường.")
                }
        }
    }
}
