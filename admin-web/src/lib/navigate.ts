/** Tải lại cả trang khi đăng nhập/đăng xuất: bỏ toàn bộ state, request đang chạy và phản hồi của phiên cũ. */
export function hardNavigate(path: "/" | "/login"): void {
  window.location.assign(path);
}
