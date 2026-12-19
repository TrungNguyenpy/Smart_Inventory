"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Facts, RefreshButton } from "@/components/inventory/parts";
import { useSession } from "@/components/session/session-provider";
import { ErrorState, LoadingState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { asApiError } from "@/lib/api";
import { cancelAction, type CancelAction } from "@/lib/document-cancel";
import { approveButton, canRequestReversal } from "@/lib/document-reversal";
import {
  hasOwnLines,
  isPosted,
  STATUS_TONES,
  statusLabel,
  stockNotice,
  typeLabel,
  fetchDocumentExact,
  type DocumentDetail,
} from "@/lib/documents";
import { EMPTY, formatDate, formatDateTime, formatQuantity } from "@/lib/format";
import { INVENTORY_KEY } from "@/lib/inventory";
import { fetchBlindSummary } from "@/lib/stocktake-count";
import { canApproveStocktake } from "@/lib/stocktake-review";
import { canOpenDocument } from "@/lib/stock-write";
import { CancelDocumentDialog } from "./cancel-dialog";
import { LineTable, MovementTable } from "./document-tables";
import { ReversalApproveDialog, ReversalRequestDialog } from "./reversal-dialogs";

const link = "text-accent underline-offset-4 hover:underline";

function useDocument(id: number | null) {
  return useQuery({
    queryKey: [INVENTORY_KEY, "document", id],
    queryFn: ({ signal }) => fetchDocumentExact(id!, signal),
    enabled: id !== null,
  });
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid gap-2">
      <h2 className="font-semibold">{title}</h2>
      {note && <p className="text-[13px] text-muted">{note}</p>}
      {children}
    </section>
  );
}

/** Dòng hàng của phiếu gốc, chỉ để tham chiếu khi yêu cầu đảo chưa ghi sổ. */
function OriginalLines({ originalId }: { originalId: number }) {
  const original = useDocument(originalId);
  return (
    <Section title={`Nội dung tham chiếu từ phiếu gốc #${originalId}`} note="Đây là dòng hàng của phiếu gốc, không phải biến động của phiếu đảo.">
      {original.data ? (
        <LineTable label="Dòng hàng của phiếu gốc" lines={original.data.lines} />
      ) : original.error ? (
        <ErrorState error={asApiError(original.error)} onRetry={() => void original.refetch()} />
      ) : (
        <LoadingState rows={2} />
      )}
    </Section>
  );
}

function StocktakeBlock({ id }: { id: number }) {
  const stocktake = useQuery({
    queryKey: [INVENTORY_KEY, "stocktake", id],
    // Chỉ phần tổng hợp, đọc qua bộ đọc đếm mù: đợt DRAFT không bao giờ có "Có chênh lệch" (đợt 4.5d, docs/72 F9);
    // số liệu chênh lệch của đợt đã chốt thuộc màn kết quả (4.5e).
    queryFn: ({ signal }) => fetchBlindSummary(id, signal),
  });
  const { user } = useSession();
  const view = stocktake.data;
  const draft = view?.status === "DRAFT";
  const posted = view?.status === "POSTED";
  return (
    <Section title="Tóm tắt kiểm kê" note={draft ? undefined : "Bảng đếm từng dòng nằm ở màn đếm; kết quả duyệt (nếu đã ghi sổ) nằm ở màn kết quả."}>
      {view ? (
        <>
          <Facts
            label="Số liệu kiểm kê"
            items={[
              ["Tổng dòng", formatQuantity(view.summary.lines)],
              ["Đã đếm", formatQuantity(view.summary.counted)],
              ["Chưa đếm", formatQuantity(view.summary.uncounted)],
              ...(view.summary.withVariance === undefined ? [] : ([["Có chênh lệch", formatQuantity(view.summary.withVariance)]] as [string, string][])),
            ]}
          />
          {draft && (
            <p className="mt-2 flex flex-wrap gap-4">
              <Link href={`/stocktakes/${id}`} className={link}>
                Mở màn đếm
              </Link>
              {canApproveStocktake(user.role) && (
                <Link href={`/stocktakes/${id}/review`} className={link}>
                  Đối chiếu và duyệt
                </Link>
              )}
            </p>
          )}
          {posted && (
            <p className="mt-2">
              <Link href={`/stocktakes/${id}`} className={link}>
                Xem kết quả
              </Link>
            </p>
          )}
        </>
      ) : stocktake.error ? (
        <ErrorState error={asApiError(stocktake.error)} onRetry={() => void stocktake.refetch()} />
      ) : (
        <LoadingState rows={2} />
      )}
    </Section>
  );
}

function emptyMovements(doc: DocumentDetail): string {
  if (doc.status === "CANCELLED") return "Không có biến động: phiếu đã hủy";
  if (!isPosted(doc.status)) return "Chưa có biến động: phiếu chưa ghi sổ";
  return doc.type === "STOCKTAKE" ? "Không có điều chỉnh tồn" : "Không có biến động";
}

function Related({ doc }: { doc: DocumentDetail }) {
  if (doc.reversesDocumentId === null && !doc.reversal) return null;
  return (
    <ul aria-label="Phiếu liên quan" className="grid gap-1">
      {doc.reversesDocumentId !== null && (
        <li>
          Phiếu gốc:{" "}
          <Link href={`/documents/${doc.reversesDocumentId}`} className={link}>
            #{doc.reversesDocumentId}
          </Link>
        </li>
      )}
      {doc.reversal && (
        <li>
          {doc.reversal.status === "DRAFT" ? "Yêu cầu đảo (chưa ghi sổ): " : "Phiếu đảo: "}
          <Link href={`/documents/${doc.reversal.id}`} className={link}>
            #{doc.reversal.id}
          </Link>
        </li>
      )}
    </ul>
  );
}

/** Hộp thoại đang mở trên trang. Chốt lúc bấm nút để phiếu đổi trạng thái giữa chừng không làm hộp thoại biến mất. */
type Opened = { kind: "cancel"; action: CancelAction } | { kind: "request" } | { kind: "approve"; originalId: number | null };

/** Hành động trên phiếu: hủy/từ chối/rút (4.5a), yêu cầu đảo và duyệt đảo (4.5b). Hộp thoại do `DocumentView` giữ (xem đó). */
function DocumentActions({ doc, done, onOpen }: { doc: DocumentDetail; done: string | null; onOpen: (opened: Opened) => void }) {
  const { user } = useSession();
  const action = cancelAction(doc, user);
  const approve = approveButton(doc, user);
  const request = canRequestReversal(doc, user);
  return (
    <>
      {done && (
        <p role="status" className="rounded-panel border border-line bg-success-soft px-3 py-2 text-success">
          {done}
        </p>
      )}
      {(action || approve || request) && (
        <div className="flex flex-wrap items-center gap-2">
          {request && <Button onClick={() => onOpen({ kind: "request" })}>Yêu cầu đảo</Button>}
          {approve && (
            <Button variant="primary" disabled={approve.disabled} onClick={() => onOpen({ kind: "approve", originalId: doc.reversesDocumentId })}>
              Duyệt đảo
            </Button>
          )}
          {action && (
            <Button variant="danger" onClick={() => onOpen({ kind: "cancel", action })}>
              {action.label}
            </Button>
          )}
          {approve?.explanation && <span className="text-[13px] text-muted">{approve.explanation}</span>}
        </div>
      )}
    </>
  );
}

function DocumentBody({ documentId, done, onOpen }: { documentId: number; done: string | null; onOpen: (opened: Opened) => void }) {
  const query = useDocument(documentId);
  const back = (
    <Link href="/documents" className={`justify-self-start ${link}`}>
      ← Chứng từ
    </Link>
  );

  if (!query.data) {
    const error = query.error ? asApiError(query.error) : null;
    return (
      <div className="grid gap-3">
        {back}
        {!error ? (
          <LoadingState />
        ) : error.status === 404 ? (
          <div role="alert" className="grid gap-1">
            <h1 className="text-xl font-semibold">Không tìm thấy trang</h1>
            <p className="text-muted">Không có chứng từ #{documentId}.</p>
          </div>
        ) : (
          <ErrorState error={error} onRetry={() => void query.refetch()} />
        )}
      </div>
    );
  }

  const doc = query.data;
  const notice = stockNotice(doc);
  const skuCodes = new Map(doc.lines.map((line) => [line.skuId, line.skuCode]));
  const decision = doc.decision;

  return (
    <div className="grid gap-3">
      {back}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">
          Chứng từ #{doc.id} · {typeLabel(doc.type)}
        </h1>
        <Badge tone={STATUS_TONES[doc.status]}>{statusLabel(doc.status, doc.type)}</Badge>
        {doc.reversal?.status === "DRAFT" && <Badge tone="warning">Đang chờ duyệt đảo</Badge>}
        <span className="ml-auto">
          <RefreshButton />
        </span>
      </div>
      {query.error && <ErrorState error={asApiError(query.error)} onRetry={() => void query.refetch()} />}
      <DocumentActions doc={doc} done={done} onOpen={onOpen} />
      {notice && (
        <p role="note" className="rounded-panel border border-line bg-warning-soft px-3 py-2 text-warning">
          {notice}
        </p>
      )}

      <Facts
        label="Thông tin phiếu"
        items={[
          ["Thời điểm nghiệp vụ", formatDateTime(doc.occurredAt)],
          ["Tạo lúc", formatDateTime(doc.createdAt)],
          ["Người tạo", doc.createdBy.fullName],
          ["Ghi sổ lúc", formatDateTime(doc.postedAt)],
          ["Người ghi sổ", doc.postedBy?.fullName ?? EMPTY],
          ["Kho", doc.locationCode],
          ["Lý do / ghi chú", doc.reason ?? EMPTY],
        ]}
      />
      {decision && (
        <p>
          {decision.action === "APPROVE" ? "Duyệt" : "Hủy"} bởi {decision.by.fullName} lúc {formatDateTime(decision.at)}
          {decision.reason ? `: ${decision.reason}` : ""}
        </p>
      )}
      <Related doc={doc} />

      {doc.warnings.length > 0 && (
        <ul aria-label="Cảnh báo" className="grid gap-1 text-warning">
          {doc.warnings.map((warning) => (
            <li key={`${warning.skuId}-${warning.lotCode}`}>
              Cận hạn tại thời điểm nhập: {skuCodes.get(warning.skuId) ?? `SKU #${warning.skuId}`}, lô {warning.lotCode}, hạn{" "}
              {formatDate(warning.expiryDate)} (khi đó còn {warning.daysLeft} ngày)
            </li>
          ))}
        </ul>
      )}

      {hasOwnLines(doc.type) && (
        <Section title="Dòng hàng">
          <LineTable label="Dòng hàng" lines={doc.lines} />
        </Section>
      )}
      {doc.type === "REVERSAL" && !isPosted(doc.status) && doc.reversesDocumentId !== null && <OriginalLines originalId={doc.reversesDocumentId} />}
      {doc.type === "STOCKTAKE" && <StocktakeBlock id={doc.id} />}

      <Section title="Biến động tồn kho" note="Những thay đổi đã thực sự ghi vào sổ cái bởi phiếu này.">
        <MovementTable movements={doc.movements} lines={doc.lines} emptyTitle={emptyMovements(doc)} />
      </Section>
    </div>
  );
}

/**
 * Mọi hộp thoại (hủy, yêu cầu đảo, duyệt đảo) nằm ở đây, ngoài phần đọc phiếu: khi vai trò đổi giữa chừng, `SessionProvider`
 * đặt lại mọi query và phần đọc phiếu quay về "Đang tải"; nếu hộp thoại nằm trong đó thì nó biến mất cùng thông báo lỗi 403
 * (E2E 4.5a, lần chạy đầu). Hộp thoại được chốt lúc bấm nút, nên phiếu đổi trạng thái cũng không làm nó biến mất.
 */
export function DocumentView({ documentId }: { documentId: number }) {
  const { user } = useSession();
  const router = useRouter();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const close = () => setOpened(null);
  return (
    <>
      <DocumentBody documentId={documentId} done={done} onOpen={setOpened} />
      {opened?.kind === "cancel" && (
        <CancelDocumentDialog
          documentId={documentId}
          action={opened.action}
          actorId={user.id}
          onClose={close}
          onDone={(message) => {
            close();
            setDone(message);
          }}
        />
      )}
      {opened?.kind === "request" && (
        <ReversalRequestDialog
          original={{ id: documentId }}
          actorId={user.id}
          onClose={close}
          onDone={(reversal) => {
            close();
            if (canOpenDocument(reversal.id)) router.push(`/documents/${reversal.id}`);
            else setDone("Đã gửi yêu cầu đảo. Hãy mở danh sách Đảo phiếu để xem.");
          }}
        />
      )}
      {opened?.kind === "approve" && (
        <ReversalApproveDialog
          reversal={{ id: documentId, reversesDocumentId: opened.originalId }}
          actorId={user.id}
          onClose={close}
          onDone={() => {
            close();
            setDone("Đã duyệt và ghi sổ phiếu đảo. Phiếu gốc đã chuyển sang Đã đảo.");
          }}
        />
      )}
    </>
  );
}
