"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Facts, RefreshButton } from "@/components/inventory/parts";
import { useSession } from "@/components/session/session-provider";
import { ErrorState, LoadingState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { asApiError } from "@/lib/api";
import { cancelAction, type CancelAction } from "@/lib/document-cancel";
import {
  hasOwnLines,
  isPosted,
  STATUS_TONES,
  statusLabel,
  stockNotice,
  typeLabel,
  fetchDocumentExact,
  type DocumentDetail,
  type StocktakeSummary,
} from "@/lib/documents";
import { EMPTY, formatDate, formatDateTime, formatQuantity } from "@/lib/format";
import { INVENTORY_KEY } from "@/lib/inventory";
import { fetchGuarded } from "@/lib/raw-fetch";
import { CancelDocumentDialog } from "./cancel-dialog";
import { LineTable, MovementTable } from "./document-tables";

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
    // Chỉ dùng phần tổng hợp; bảng đếm từng dòng thuộc đợt 4.5.
    queryFn: ({ signal }) => fetchGuarded<StocktakeSummary>(`/api/stocktakes/${id}?size=1`, signal),
  });
  const summary = stocktake.data?.summary;
  return (
    <Section title="Tóm tắt kiểm kê" note="Bảng đếm từng dòng sẽ có ở đợt 4.5.">
      {summary ? (
        <Facts
          label="Số liệu kiểm kê"
          items={[
            ["Tổng dòng", formatQuantity(summary.lines)],
            ["Đã đếm", formatQuantity(summary.counted)],
            ["Chưa đếm", formatQuantity(summary.uncounted)],
            ["Có chênh lệch", formatQuantity(summary.withVariance)],
          ]}
        />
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

/** Hành động trên phiếu. Đợt 4.5a: chỉ hủy phiếu nháp; yêu cầu và duyệt đảo thêm ở 4.5b. */
function DocumentActions({ doc }: { doc: DocumentDetail }) {
  const { user } = useSession();
  /** Hành động đang mở hộp thoại, chốt lúc mở: phiếu đọc lại sau lỗi (ví dụ đã được duyệt) không được làm hộp thoại biến mất cùng thông báo lỗi. */
  const [opened, setOpened] = useState<CancelAction | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const action = cancelAction(doc, user);
  return (
    <>
      {done && (
        <p role="status" className="rounded-panel border border-line bg-success-soft px-3 py-2 text-success">
          {done}
        </p>
      )}
      {action && (
        <div className="flex gap-2">
          <Button variant="danger" onClick={() => setOpened(action)}>
            {action.label}
          </Button>
        </div>
      )}
      {opened && (
        <CancelDocumentDialog
          documentId={doc.id}
          action={opened}
          actorId={user.id}
          onClose={() => setOpened(null)}
          onDone={(message) => {
            setOpened(null);
            setDone(message);
          }}
        />
      )}
    </>
  );
}

export function DocumentView({ documentId }: { documentId: number }) {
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
      <DocumentActions doc={doc} />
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
