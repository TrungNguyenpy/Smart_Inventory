import type { CurrentUser } from "./auth";
import type { DocumentDetail } from "./documents";

/**
 * Hủy phiếu nháp (đợt 4.5a, docs/66 mục 3.1). Backend là nơi quyết định quyền và trạng thái; hàm ở đây chỉ chọn
 * có hiện nút hay không và nhãn nào, để người dùng không phải đoán. Không có `requestId`: hủy tự idempotent theo trạng thái.
 */

export const REASON_MIN = 3;
export const REASON_MAX = 200;

/** Lý do 3-200 ký tự sau khi cắt khoảng trắng hai đầu (cùng cách Backend đếm). Chỉ kiểm độ dài, không đoán nội dung. */
export function reasonProblem(text: string): string | null {
  const length = text.trim().length;
  if (length === 0) return "Bắt buộc nhập lý do";
  if (length < REASON_MIN) return `Lý do tối thiểu ${REASON_MIN} ký tự`;
  if (length > REASON_MAX) return `Lý do tối đa ${REASON_MAX} ký tự`;
  return null;
}

export type CancelAction = {
  /** Nhãn nút trên trang chi tiết. */
  label: string;
  title: string;
  description: string;
  reasonLabel: string;
  confirmLabel: string;
  success: string;
};

type DocForCancel = Pick<DocumentDetail, "type" | "status"> & { createdBy: { id: number } };
type UserForCancel = Pick<CurrentUser, "id" | "role">;

/**
 * Hành động hủy áp dụng cho phiếu này với người này, hoặc `null` nếu không có.
 * - Chỉ phiếu `DRAFT` của hai loại có nháp trên Backend: yêu cầu đảo và đợt kiểm kê.
 * - Người tạo (kể cả STAFF) hoặc OWNER/MANAGER.
 * - Yêu cầu đảo: người yêu cầu "Rút yêu cầu"; người khác có quyền "Từ chối". Cùng một endpoint `cancel`.
 */
export function cancelAction(doc: DocForCancel, user: UserForCancel): CancelAction | null {
  if (doc.status !== "DRAFT") return null;
  const isCreator = doc.createdBy.id === user.id;
  const canManage = user.role === "OWNER" || user.role === "MANAGER";
  if (!isCreator && !canManage) return null;

  if (doc.type === "REVERSAL") {
    if (isCreator) {
      return {
        label: "Rút yêu cầu",
        title: "Rút yêu cầu đảo phiếu",
        description: "Yêu cầu sẽ bị hủy, phiếu gốc giữ nguyên trạng thái và tồn kho không đổi. Có thể yêu cầu đảo lại sau đó.",
        reasonLabel: "Lý do rút yêu cầu",
        confirmLabel: "Rút yêu cầu",
        success: "Đã rút yêu cầu đảo.",
      };
    }
    return {
      label: "Từ chối",
      title: "Từ chối yêu cầu đảo phiếu",
      description: "Yêu cầu sẽ bị hủy, phiếu gốc giữ nguyên trạng thái và tồn kho không đổi. Người yêu cầu có thể gửi yêu cầu mới.",
      reasonLabel: "Lý do từ chối",
      confirmLabel: "Từ chối yêu cầu",
      success: "Đã từ chối yêu cầu đảo.",
    };
  }
  if (doc.type === "STOCKTAKE") {
    return {
      label: "Hủy đợt kiểm kê",
      title: "Hủy đợt kiểm kê",
      description:
        "Đợt kiểm kê bị hủy sẽ không ghi sổ và không điều chỉnh tồn kho. Các SKU được giải phóng để tạo đợt mới. Số đã đếm vẫn được giữ lại trong lịch sử.",
      reasonLabel: "Lý do hủy đợt",
      confirmLabel: "Hủy đợt kiểm kê",
      success: "Đã hủy đợt kiểm kê.",
    };
  }
  return null;
}
