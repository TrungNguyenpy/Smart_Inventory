import type { IssueAllocation, IssueCandidate, IssueShortage } from "./issue-preview";

/**
 * Kiểu của `POST /api/wastes/preview` (Backend `WastePreview`, docs/62 mục 2). Khác xuất kho ở tên trường `lots`:
 * các lô được nêu trong request (không có xếp hạng FEFO, `fefoOverride` luôn false). Số và ID đã giải mã chính xác (4.4a).
 */
export type WastePreview = {
  occurredAt: string;
  feasible: boolean;
  lines: IssueAllocation[];
  shortages: IssueShortage[];
  lots: IssueCandidate[];
  note: string;
};
