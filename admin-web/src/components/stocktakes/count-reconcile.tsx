"use client";

import { useState, useSyncExternalStore } from "react";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { asApiError } from "@/lib/api";
import { discardUnresolved, isSending, resendCount, snapshot, subscribe, unresolvedLines, type Pending } from "@/lib/count-drafts";
import { field, literalOf, parseJsonExact } from "@/lib/exact-json";
import { plainDecimal } from "@/lib/exact-decode";
import { formatDateTime, formatQuantity } from "@/lib/format";
import { fetchBlindHistory, type CountResult } from "@/lib/stocktake-count";

const MINUTE = 60_000;

function sentSummary(pending: Pending): { qty: string; note: string | null } {
  try {
    const root = parseJsonExact(pending.draft.sent?.body ?? "{}");
    const literal = literalOf(field(root, "enteredQty"));
    const note = field(root, "note");
    return { qty: literal === null ? "?" : plainDecimal(literal), note: typeof note === "string" ? note : null };
  } catch {
    return { qty: "?", note: null };
  }
}

/**
 * Đối soát các lần đếm chưa rõ kết quả của đợt (docs/72 N9, N13). Đọc từ kho nháp nên **luôn hiện**, kể cả khi đợt đã đóng
 * và bảng đếm bị ẩn, và kể cả khi dòng đó không nằm ở trang đang xem. "Kiểm tra" rồi mới "Gửi lại đúng nội dung cũ"
 * (cùng `requestId`, đúng chuỗi thân đã lưu; Backend replay nếu đã ghi). Không tự gửi lại.
 */
export function CountReconcile({ stocktakeId, onResolved }: { stocktakeId: number; onResolved: (result: CountResult | null) => Promise<void> | void }) {
  const { user } = useSession();
  useSyncExternalStore(subscribe, snapshot, () => 0);
  const entries = unresolvedLines(user.id, stocktakeId);
  const [checked, setChecked] = useState<Record<number, string>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [discarding, setDiscarding] = useState<number | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [busyAll, setBusyAll] = useState(false);
  if (entries.length === 0) return null;

  async function verify(entry: Pending): Promise<void> {
    const sentAt = Date.parse(entry.draft.sent?.at ?? "");
    try {
      const history = await fetchBlindHistory(stocktakeId, entry.lotId, 0);
      const mine = history.items.filter((item) => item.countedBy.id === user.id && Date.parse(item.countedAt) >= sentAt - MINUTE);
      const text =
        mine.length > 0
          ? `Có ${mine.length} lần đếm của tài khoản này trên dòng từ ${formatDateTime(new Date(sentAt - MINUTE).toISOString())} (lần mới nhất lúc ${formatDateTime(mine[0]!.countedAt)}). Không xác định được lần nào là kết quả của lần gửi này.`
          : `Chưa thấy lần đếm nào của tài khoản này trên dòng kể từ lần gửi lúc ${formatDateTime(entry.draft.sent?.at)}. Chưa có bằng chứng máy chủ đã nhận; nếu máy chủ vẫn đang xử lý, kết quả có thể xuất hiện muộn.`;
      setChecked((current) => ({ ...current, [entry.lotId]: `${text} Gửi lại đúng nội dung cũ là an toàn: máy chủ nhận theo mã yêu cầu cũ.` }));
      setErrors((current) => ({ ...current, [entry.lotId]: "" }));
    } catch (caught) {
      setErrors((current) => ({ ...current, [entry.lotId]: asApiError(caught).detail }));
    }
  }

  async function resend(entry: Pending): Promise<boolean> {
    try {
      const outcome = await resendCount({ userId: user.id, stocktakeId, lotId: entry.lotId });
      if (outcome.status !== "sent") return false;
      setNotes((current) => ({ ...current, [entry.lotId]: outcome.result.replayed ? "Máy chủ đã nhận lần gửi trước, không ghi thêm." : "Đã ghi." }));
      await onResolved(outcome.result);
      return true;
    } catch (caught) {
      setErrors((current) => ({ ...current, [entry.lotId]: asApiError(caught).detail }));
      await onResolved(null);
      return false;
    }
  }

  async function checkAll() {
    setBusyAll(true);
    for (const entry of entries) await verify(entry);
    setBusyAll(false);
  }

  async function resendAll() {
    setBusyAll(true);
    for (const entry of entries) {
      // Tuần tự, không song song; dừng ở lỗi đầu tiên để không dồn thêm request khi mạng chưa ổn.
      if (!(await resend(entry))) break;
    }
    setBusyAll(false);
  }

  const allChecked = entries.every((entry) => checked[entry.lotId] !== undefined);

  return (
    <section aria-label="Đối soát lần đếm chưa rõ kết quả" className="grid gap-2 rounded-panel border border-warning bg-warning-soft px-3 py-2 text-[13px]">
      <p className="font-medium text-warning">{entries.length} lần đếm chưa rõ kết quả</p>
      <p>Chưa biết máy chủ đã ghi các lần đếm này hay chưa. Các dòng này bị khóa. Kiểm tra rồi gửi lại đúng nội dung cũ; không nhập lại số khác trước khi đối soát.</p>
      {entries.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" loading={busyAll} onClick={() => void checkAll()}>
            Kiểm tra tất cả
          </Button>
          <Button size="sm" variant="primary" loading={busyAll} disabled={!allChecked} onClick={() => void resendAll()}>
            Gửi lại tất cả (lần lượt)
          </Button>
        </div>
      )}
      <ul className="grid gap-2">
        {entries.map((entry) => {
          const summary = sentSummary(entry);
          const sending = isSending(stocktakeId, entry.lotId);
          return (
            <li key={entry.lotId} className="grid gap-1 rounded-control border border-line bg-surface px-2 py-1.5">
              <p>
                <strong className="font-mono">{entry.draft.data.label || `Lô #${entry.lotId}`}</strong>: đã gửi số {formatQuantity(summary.qty)}
                {summary.note ? `, ghi chú "${summary.note}"` : ""} lúc {formatDateTime(entry.draft.sent?.at)}
              </p>
              <p className="text-muted">
                Mã yêu cầu: <code className="font-mono">{entry.draft.intent.requestId}</code>
              </p>
              {checked[entry.lotId] && <p role="status">{checked[entry.lotId]}</p>}
              {notes[entry.lotId] && <p role="status">{notes[entry.lotId]}</p>}
              {errors[entry.lotId] && (
                <p role="alert" className="text-danger">
                  {errors[entry.lotId]}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" disabled={sending || busyAll} aria-label={`Kiểm tra ${entry.draft.data.label}`} onClick={() => void verify(entry)}>
                  Kiểm tra
                </Button>
                {checked[entry.lotId] !== undefined && (
                  <Button size="sm" variant="primary" disabled={sending || busyAll} aria-label={`Gửi lại đúng nội dung cũ ${entry.draft.data.label}`} onClick={() => void resend(entry)}>
                    Gửi lại đúng nội dung cũ
                  </Button>
                )}
                <Button size="sm" variant="ghost" disabled={sending || busyAll} onClick={() => (setAccepted(false), setDiscarding(discarding === entry.lotId ? null : entry.lotId))}>
                  Bỏ yêu cầu cũ
                </Button>
              </div>
              {discarding === entry.lotId && (
                <div className="grid gap-1.5">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
                    <span>Tôi đã kiểm tra lịch sử đếm của dòng và chấp nhận rủi ro đếm thừa.</span>
                  </label>
                  <div>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={!accepted}
                      onClick={() => {
                        discardUnresolved(user.id, stocktakeId, entry.lotId);
                        setDiscarding(null);
                        void onResolved(null);
                      }}
                    >
                      Bỏ yêu cầu cũ, nhập lại số đếm
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
