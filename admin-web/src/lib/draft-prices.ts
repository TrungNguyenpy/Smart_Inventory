import { loadDraft, saveDraft } from "./draft-store";
import { withoutKey } from "./stock-write";

/** Các form chứng từ có giá nhập trong nháp (đợt 4.4c). Mỗi form một khóa nháp riêng. */
export const PRICED_FORMS = ["receipt", "opening"] as const;
export type PricedForm = (typeof PRICED_FORMS)[number];

type Line = { unitCost?: string };
type PricedData = { occurredAt?: string; lines?: Line[] };

const withoutPrice = (node: unknown): unknown =>
  Array.isArray(node)
    ? node.map(withoutPrice)
    : node && typeof node === "object"
      ? Object.fromEntries(Object.entries(node).filter(([key]) => key !== "unitCost").map(([key, value]) => [key, withoutPrice(value)]))
      : node;

export function bodyHasPrice(body: string): boolean {
  const parsed = JSON.parse(body) as { lines?: { unitCost?: unknown }[] };
  return parsed.lines?.some((line) => line.unitCost !== undefined) ?? false;
}

/**
 * Tài khoản bị hạ xuống STAFF: gỡ giá (và thời điểm nghiệp vụ chưa gửi) khỏi nháp đang lưu trong trình duyệt.
 * Giữ `requestId` và các dòng hàng để đối soát; thân đã gửi mà có giá thì bị gỡ giá và đánh dấu `redacted`,
 * từ đó không gửi lại được. Không đụng vào nháp không có giá. Trả về các form đã đổi.
 */
export function stripPrices(userId: number, forms: readonly PricedForm[] = PRICED_FORMS): PricedForm[] {
  const changed: PricedForm[] = [];
  for (const form of forms) {
    const draft = loadDraft<PricedData>(userId, form);
    if (!draft) continue;
    const { data, intent, sent } = draft;
    const dataHasPrice = (data.occurredAt ?? "") !== "" || (data.lines ?? []).some((line) => (line.unitCost ?? "") !== "");
    const sentHasPrice = sent !== undefined && !sent.redacted && bodyHasPrice(sent.body);
    if (!dataHasPrice && !sentHasPrice) continue;
    const nextData = { ...data, occurredAt: "", lines: (data.lines ?? []).map((line) => ({ ...line, unitCost: "" })) };
    const nextIntent = sentHasPrice && intent.sentPayload !== null ? { ...intent, sentPayload: JSON.stringify(withoutPrice(JSON.parse(intent.sentPayload))) } : intent;
    const nextSent = sentHasPrice && sent ? { ...sent, body: withoutKey(sent.body, "unitCost"), redacted: true as const } : sent;
    saveDraft(userId, form, nextData, nextIntent, nextSent);
    changed.push(form);
  }
  return changed;
}
