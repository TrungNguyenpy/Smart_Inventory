"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { RequireRole } from "@/components/form/form-parts";
import { UnknownOutcome, type Verification } from "@/components/form/unknown-outcome";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { apiFetch, asApiError } from "@/lib/api";
import type { DocumentListItem } from "@/lib/documents";
import { classifyFailure } from "@/lib/form/failure";
import { formatDateTime } from "@/lib/format";
import { withQuery } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import type { ApiError } from "@/lib/problem";
import { sendBody, type ExactResponse } from "@/lib/raw-fetch";
import { canOpenDocument } from "@/lib/stock-write";
import {
  canCreateStocktake,
  emptyStocktake,
  exceedsLineLimit,
  idsOf,
  marksOf,
  MAX_SKUS,
  MAX_STOCKTAKE_LINES,
  reasonProblem,
  scopeProblem,
  sentSummary,
  splitStocktakeErrors,
  stocktakeBody,
  stocktakePayload,
  STOCKTAKE_REASON_MAX,
  totalLots,
  type SelectedSku,
  type SkuMark,
  type StocktakeData,
} from "@/lib/stocktake";
import { useDraft, type SendResult } from "@/lib/use-draft";
import { StocktakePicker } from "./stocktake-picker";

const link = "text-accent underline-offset-4 hover:underline";
const MARK_TEXT: Record<SkuMark, string> = { busy: "Đang nằm trong đợt kiểm kê khác", empty: "Không còn lô tồn" };
const DISCARD_STAFF = "Chỉ quản lý hoặc chủ sở hữu được bỏ yêu cầu chưa rõ kết quả.";

type Created = { id: number };
type Done = { id: number; replayed: boolean };

/** Tạo đợt kiểm kê (đợt 4.5c, docs/70). Chỉ OWNER/MANAGER; Backend vẫn kiểm quyền ở mỗi request. */
function StocktakeCreate() {
  const { user } = useSession();
  const router = useRouter();
  const client = useQueryClient();
  const [initial] = useState(emptyStocktake);
  const draft = useDraft<StocktakeData>(user.id, "stocktake", initial);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [checked, setChecked] = useState(false);
  const [resending, setResending] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const { data } = draft;
  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  const [sentIds, setSentIds] = useState<number[]>([]);

  const reasonError = reasonProblem(data.reason);
  const scopeError = scopeProblem(data.skus);
  const payload = !reasonError && !scopeError ? stocktakePayload(data) : null;
  const locked = draft.busy || draft.unresolved || done !== null;
  const showUnresolved = draft.unresolved || resending;
  const marks = marksOf(failure);
  // Lỗi nêu tên SKU (bận, hết tồn) hiện ở khối riêng bên dưới; mọi lỗi khác đi qua bộ chia lỗi.
  const server = splitStocktakeErrors(marks.size > 0 ? null : failure, sentIds);
  const stocktakeLinks = idsOf(failure, "stocktakeIds").filter(canOpenDocument);
  const lots = totalLots(data.skus);

  function report(error: unknown) {
    if (classifyFailure(error) === "silent") return;
    const api = asApiError(error);
    // Hai mã 403 đều nghĩa là quyền hiện tại có thể đã khác: đọc lại vai trò. Nháp và thông tin đối soát giữ nguyên.
    if (api.code === "FORBIDDEN" || api.code === "PERMISSION_DENIED") void client.invalidateQueries({ queryKey: ["me"] });
    setFailure(api);
  }

  async function write(action: () => Promise<SendResult<ExactResponse<Created>>>) {
    setFailure(null);
    try {
      const result = await action();
      if (result.status !== "sent") return;
      const created = result.result.data;
      setDone({ id: created.id, replayed: result.result.replayed });
      void client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== "me" });
      if (canOpenDocument(created.id)) router.push(`/documents/${created.id}`);
    } catch (error) {
      report(error);
    }
  }

  const post = (body: string) => sendBody<Created>("/api/stocktakes", body, { userId: user.id });

  async function submit() {
    setChecked(true);
    if (!payload || locked) return;
    setSentIds(payload.skuIds);
    await write(() => draft.submit(payload, stocktakeBody(payload), post));
  }

  async function resend() {
    setResending(draft.unresolved);
    try {
      await write(() => draft.resend(post));
    } finally {
      setResending(false);
    }
  }

  /** Thêm SKU vào danh sách MỚI NHẤT (kể cả khi lần tải nhiều trang bắt đầu từ trước), loại trùng, không vượt giới hạn. */
  function addSkus(skus: SelectedSku[]) {
    const current = dataRef.current;
    const have = new Set(current.skus.map((sku) => sku.skuId));
    const fresh = skus.filter((sku, index) => !have.has(sku.skuId) && skus.findIndex((other) => other.skuId === sku.skuId) === index);
    if (fresh.length === 0 || current.skus.length + fresh.length > MAX_SKUS) return;
    draft.setData({ ...current, skus: [...current.skus, ...fresh] });
  }

  function removeSkus(ids: Set<number>) {
    const current = dataRef.current;
    draft.setData({ ...current, skus: current.skus.filter((sku) => !ids.has(sku.skuId)) });
  }

  async function verify(): Promise<Verification> {
    const path = withQuery("/api/documents", { type: "STOCKTAKE", status: "DRAFT", createdBy: user.id, size: 5 });
    const page = await apiFetch<Page<DocumentListItem>>(path);
    const at = draft.sent?.at ? formatDateTime(draft.sent.at) : "không rõ";
    if (page.items.length === 0) {
      return {
        message: `Chưa thấy đợt kiểm kê nào đang kiểm do tài khoản này tạo. Chưa có bằng chứng máy chủ đã nhận lần gửi lúc ${at}; nếu máy chủ vẫn đang xử lý, kết quả có thể xuất hiện muộn. Gửi lại đúng nội dung cũ là an toàn: máy chủ nhận theo mã yêu cầu cũ.`,
        canResend: true,
      };
    }
    const list = page.items.map((item) => `#${item.id} (tạo lúc ${formatDateTime(item.createdAt)})`).join(", ");
    const newest = page.items[0]!;
    return {
      message: `Tài khoản này có đợt đang kiểm: ${list}. Chưa có bằng chứng đợt nào là kết quả của lần gửi lúc ${at}. Gửi lại đúng nội dung cũ là an toàn: nếu máy chủ đã nhận lần trước, nó trả lại chính đợt đó và không tạo thêm.`,
      canResend: true,
      link: canOpenDocument(newest.id) ? { href: `/documents/${newest.id}`, label: `Mở đợt #${newest.id}` } : undefined,
    };
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    }
  }

  if (done) {
    return (
      <div className="grid max-w-xl gap-3">
        <h1 className="text-xl font-semibold">Tạo đợt kiểm kê</h1>
        <p role="status">
          {done.replayed ? `Máy chủ đã nhận lần gửi trước: đây là đợt kiểm kê #${done.id}, không tạo thêm đợt mới.` : `Đã tạo đợt kiểm kê #${done.id}.`}
          {canOpenDocument(done.id) ? " Đang mở chứng từ…" : " Mã đợt dài hơn 15 chữ số nên trang chi tiết hiện chưa mở được; tra đợt trong danh sách Kiểm kê."}
        </p>
        <Link href="/stocktakes" className={link}>
          Đến danh sách Kiểm kê
        </Link>
      </div>
    );
  }

  const summary = draft.sent ? sentSummary(draft.sent.body) : null;
  const rowMark = (sku: SelectedSku): string | undefined => {
    const mark = marks.get(sku.skuId);
    return mark ? MARK_TEXT[mark] : server.bySku[sku.skuId];
  };
  const markedIds = (kind: SkuMark) => new Set(data.skus.filter((sku) => marks.get(sku.skuId) === kind).map((sku) => sku.skuId));
  const busyIds = markedIds("busy");
  const emptyIds = markedIds("empty");

  return (
    <div className="grid max-w-4xl gap-3" onKeyDown={onKeyDown}>
      <h1 className="text-xl font-semibold">Tạo đợt kiểm kê</h1>
      {!draft.stored && (
        <p role="alert" className="text-[13px] text-danger">
          Trình duyệt không lưu được nháp: tải lại trang sẽ mất danh sách SKU và mã yêu cầu.
        </p>
      )}

      {showUnresolved && (
        <div className="grid gap-2">
          <UnknownOutcome verify={verify} onResend={() => void resend()} resendLabel="Gửi lại đúng nội dung cũ" />
          <section aria-label="Nội dung đã gửi" className="grid gap-1 rounded-panel border border-line px-3 py-2 text-[13px]">
            <p className="text-muted">
              Gửi lúc {formatDateTime(draft.sent?.at)} · Mã yêu cầu <code className="font-mono select-all">{draft.requestId}</code>
            </p>
            {summary ? (
              <>
                <p>
                  {summary.skuIds.length} SKU:{" "}
                  {summary.skuIds.map((id) => data.skus.find((sku) => sku.skuId === id)?.code ?? `#${id}`).join(", ")}
                </p>
                <p>Lý do: {summary.reason}</p>
              </>
            ) : (
              <p role="alert">Không còn nội dung đã gửi để gửi lại.</p>
            )}
            {user.role === "OWNER" || user.role === "MANAGER" ? (
              <div className="grid gap-1 border-t border-line pt-2">
                <p>
                  Bỏ yêu cầu cũ để tạo yêu cầu mới <strong>có thể tạo thừa một đợt</strong> nếu máy chủ đã nhận lần trước.
                </p>
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={confirmDiscard} onChange={(event) => setConfirmDiscard(event.target.checked)} />
                  Tôi đã kiểm tra danh sách đợt kiểm kê và chấp nhận rủi ro tạo thừa
                </label>
                <div>
                  <Button
                    disabled={!confirmDiscard || draft.busy}
                    onClick={() => {
                      draft.startNewRequest();
                      setConfirmDiscard(false);
                      setFailure(null);
                    }}
                  >
                    Bỏ yêu cầu cũ, tạo yêu cầu mới
                  </Button>
                </div>
              </div>
            ) : (
              <p className="border-t border-line pt-2">{DISCARD_STAFF}</p>
            )}
          </section>
        </div>
      )}

      {failure && server.general && <ErrorAlert error={server.general} />}
      {failure && marks.size > 0 && (
        <div role="alert" className="grid gap-1 rounded-panel border border-danger bg-danger-soft px-3 py-2 text-[13px]">
          <p className="text-danger">{failure.detail}</p>
          {failure.code === "STOCKTAKE_SKU_BUSY" && stocktakeLinks.length > 0 && (
            <p>
              Đợt đang giữ SKU:{" "}
              {stocktakeLinks.map((id, index) => (
                <span key={id}>
                  {index > 0 && ", "}
                  <Link href={`/documents/${id}`} className={link}>
                    #{id}
                  </Link>
                </span>
              ))}
            </p>
          )}
          <p className="text-muted">Không có đợt nào được tạo. Các SKU bị nêu được đánh dấu trong danh sách bên dưới.</p>
          <div className="flex flex-wrap gap-2">
            {busyIds.size > 0 && (
              <Button
                size="sm"
                onClick={() => {
                  removeSkus(busyIds);
                  setFailure(null);
                }}
              >
                Bỏ các SKU bận khỏi danh sách
              </Button>
            )}
            {emptyIds.size > 0 && (
              <Button
                size="sm"
                onClick={() => {
                  removeSkus(emptyIds);
                  setFailure(null);
                }}
              >
                Bỏ các SKU hết tồn khỏi danh sách
              </Button>
            )}
          </div>
        </div>
      )}

      {!showUnresolved && (
        <>
          <fieldset disabled={locked} className="grid min-w-0 gap-3">
            <Field label="Lý do kiểm kê" hint={`Bắt buộc, 3-${STOCKTAKE_REASON_MAX} ký tự (đã nhập ${data.reason.trim().length})`} error={(checked ? reasonError : undefined) ?? server.reason}>
              {(control) => <Input {...control} value={data.reason} onChange={(event) => draft.setData({ ...dataRef.current, reason: event.target.value })} />}
            </Field>
            <StocktakePicker selected={data.skus} disabled={locked} onAdd={addSkus} />
          </fieldset>

          <section aria-label="Phạm vi đợt kiểm kê" className="grid gap-1.5">
            <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px]">
              <span>
                SKU đã chọn: <strong className="tabular-nums">{data.skus.length}/{MAX_SKUS}</strong>
              </span>
              <span>
                Tổng lô còn tồn của các SKU đã chọn: <strong className="tabular-nums">{lots}</strong>
              </span>
              <span className="text-muted">(số liệu lúc chọn; số dòng thật do máy chủ tính khi tạo đợt)</span>
            </p>
            {exceedsLineLimit(data.skus) && (
              <p role="status" className="text-[13px] text-warning">
                Tổng lô lớn hơn {MAX_STOCKTAKE_LINES}: đợt có thể vượt giới hạn {MAX_STOCKTAKE_LINES} dòng, máy chủ sẽ từ chối. Cân nhắc chia thành nhiều đợt.
              </p>
            )}
            {(checked ? scopeError : undefined) ?? server.scope ? (
              <p role="alert" className="text-[13px] text-danger">
                {(checked ? scopeError : undefined) ?? server.scope}
              </p>
            ) : null}
            {data.skus.length > 0 && (
              <div className="max-h-96 overflow-auto rounded-panel border border-line">
                <table aria-label="SKU đã chọn" className="w-full text-[13px]">
                  <thead className="sticky top-0 bg-subtle text-left">
                    <tr>
                      <th className="px-2 py-1 font-medium">Mã</th>
                      <th className="px-2 py-1 font-medium">Tên</th>
                      <th className="px-2 py-1 text-right font-medium">Lô còn tồn</th>
                      <th className="px-2 py-1 font-medium">Ghi chú</th>
                      <th className="px-2 py-1" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.skus.map((sku) => {
                      const note = rowMark(sku);
                      return (
                        <tr key={sku.skuId} className="border-t border-line">
                          <td className="px-2 py-1 font-mono">{sku.code}</td>
                          <td className="px-2 py-1">{sku.name}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{sku.lotCount}</td>
                          <td className="px-2 py-1">
                            {!sku.active && <Badge>Ngừng hoạt động</Badge>}
                            {note && <span className="text-danger"> {note}</span>}
                          </td>
                          <td className="px-2 py-1 text-right">
                            <Button size="sm" variant="ghost" disabled={locked} aria-label={`Bỏ ${sku.code}`} onClick={() => removeSkus(new Set([sku.skuId]))}>
                              Bỏ
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" loading={draft.busy} disabled={locked} onClick={() => void submit()}>
              Tạo đợt kiểm kê
            </Button>
            <Link href="/stocktakes" className={link}>
              Hủy
            </Link>
            <span className="text-[13px] text-muted">Ctrl+Enter để tạo</span>
          </div>
        </>
      )}
    </div>
  );
}

export function StocktakeCreatePage() {
  return (
    <RequireRole allow={canCreateStocktake} backHref="/stocktakes" backLabel="Kiểm kê">
      <StocktakeCreate />
    </RequireRole>
  );
}

