"use client";

import { InboundForm } from "./inbound-form";

// Phần dùng chung đã chuyển sang `inbound-form.tsx` (đợt 4.4c). Giữ nguyên tên export cũ để mã và test 4.4b không đổi.
export {
  bodyHasPrice, checkReceiptLine, emptyReceipt, newReceiptLine, previewPayload, receiptBody, receiptPayload,
  type LargeQuantity, type LineProblems, type ReceiptData, type ReceiptLine, type ReceiptPreview,
} from "./inbound-form";

/** Phiếu Nhập kho (đợt 4.4b; docs/56). */
export function ReceiptForm() {
  return <InboundForm kind="RECEIPT" />;
}
