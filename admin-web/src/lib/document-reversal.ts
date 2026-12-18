import type { CurrentUser } from "./auth";
import type { DocumentDetail } from "./documents";

/**
 * Đảo phiếu (đợt 4.5b, docs/68). Backend là nơi quyết định mọi điều kiện nghiệp vụ (kiểm kê, thiếu hàng, quyền);
 * hàm ở đây chỉ chọn có hiện nút hay không, để người dùng không phải đoán. Không tính toán tồn kho.
 */

/** Các loại phiếu Backend cho đảo (docs/28 mục 5.5). Không đảo phiếu đảo, không đảo kiểm kê. */
export const REVERSIBLE_TYPES = ["OPENING", "RECEIPT", "ISSUE", "WASTE"] as const;

type UserRef = Pick<CurrentUser, "id" | "role">;
const canManage = (user: UserRef): boolean => user.role === "OWNER" || user.role === "MANAGER";

/** Phiếu đã ghi sổ, loại đảo được, chưa có yêu cầu đảo đang chờ hay phiếu đảo đã ghi sổ (`reversal === null`). */
export function canRequestReversal(doc: Pick<DocumentDetail, "type" | "status" | "reversal">, user: UserRef): boolean {
  return canManage(user) && doc.status === "POSTED" && doc.reversal === null && (REVERSIBLE_TYPES as readonly string[]).includes(doc.type);
}

export type ApproveButton = { disabled: boolean; explanation: string | null };

export const SELF_APPROVE_NOTE = "Người yêu cầu không tự duyệt được. Cần một OWNER hoặc MANAGER khác duyệt.";

/** Nút "Duyệt đảo": chỉ cho phiếu đảo đang chờ. Người yêu cầu thấy nút bị vô hiệu kèm lời giải thích (Q4). */
export function approveButton(doc: Pick<DocumentDetail, "type" | "status"> & { createdBy: { id: number } }, user: UserRef): ApproveButton | null {
  if (doc.type !== "REVERSAL" || doc.status !== "DRAFT" || !canManage(user)) return null;
  return doc.createdBy.id === user.id ? { disabled: true, explanation: SELF_APPROVE_NOTE } : { disabled: false, explanation: null };
}
