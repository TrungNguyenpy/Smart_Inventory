import { formatDate, formatQuantity, formatWithUnit } from "@/lib/format";
import { SHORTAGE_TEXT, type IssuePreview, type IssueShortage } from "@/lib/issue-preview";

/** Mục thiếu hàng do Backend báo (xem trước hoặc lỗi 409 khi ghi). Chỉ hiển thị số Backend trả. */
export function ShortageList({ items }: { items: IssueShortage[] }) {
  return (
    <ul aria-label="Thiếu hàng" className="grid gap-1 text-[13px] text-danger">
      {items.map((item, index) => (
        <li key={index}>
          <span className="font-mono">{item.skuCode}</span>
          {item.lotCode ? ` · lô ${item.lotCode}` : ""}: cần {formatWithUnit(item.requested, item.baseUnit)}, khả dụng tại thời điểm nghiệp vụ {formatWithUnit(item.availableAtTime, item.baseUnit)}, tồn hiện tại{" "}
          {formatWithUnit(item.availableNow, item.baseUnit)}. {SHORTAGE_TEXT[item.code]}.
        </li>
      ))}
    </ul>
  );
}

/**
 * Bản xem trước xuất kho do Backend tính: phân bổ lô (FEFO hoặc lô chỉ định), thiếu hàng, lô ứng viên.
 * Web không tự phân bổ, không cộng, không nhân.
 */
export function IssuePreviewPanel({ preview, showCandidates, skuName }: { preview: IssuePreview; showCandidates: boolean; skuName: (skuId: number) => string }) {
  return (
    <section aria-label="Xem trước" className="grid gap-2 rounded-panel border border-line bg-surface p-3">
      <h2 className="font-semibold">Xem trước</h2>
      {preview.feasible ? (
        <div className="overflow-x-auto">
          <table aria-label="Phân bổ lô" className="w-full text-[13px]">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 pr-3 font-medium">Dòng</th>
                <th className="py-1 pr-3 font-medium">SKU</th>
                <th className="py-1 pr-3 font-medium">Lô</th>
                <th className="py-1 pr-3 font-medium">Hạn dùng</th>
                <th className="py-1 pr-3 text-right font-medium">Xuất</th>
                <th className="py-1 text-right font-medium">Quy đổi</th>
              </tr>
            </thead>
            <tbody>
              {preview.lines.map((line, at) => (
                <tr key={at} className="border-t border-line">
                  <td className="py-1 pr-3">{line.index + 1}</td>
                  <td className="py-1 pr-3 font-mono">{line.skuCode}</td>
                  <td className="py-1 pr-3">
                    {line.lotCode}
                    {line.fefoOverride ? " (chỉ định)" : ""}
                  </td>
                  <td className="py-1 pr-3">{formatDate(line.expiryDate)}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{formatWithUnit(line.enteredQty, line.unitCode)}</td>
                  <td className="py-1 text-right tabular-nums">{formatWithUnit(line.baseQty, line.baseUnit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <p role="alert" className="text-[13px] font-medium text-danger">
            Không đủ hàng để xuất. Không thể ghi sổ cho tới khi sửa số lượng và xem trước lại.
          </p>
          <ShortageList items={preview.shortages} />
        </>
      )}
      {showCandidates && preview.candidates.length > 0 && (
        <div className="overflow-x-auto">
          <table aria-label="Lô ứng viên" className="w-full text-[13px]">
            <caption className="py-1 text-left text-muted">Lô ứng viên (theo thứ hạng FEFO của Backend)</caption>
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 pr-3 font-medium">SKU</th>
                <th className="py-1 pr-3 font-medium">Lô</th>
                <th className="py-1 pr-3 font-medium">Hạn dùng</th>
                <th className="py-1 pr-3 text-right font-medium">Tồn hiện tại</th>
                <th className="py-1 pr-3 text-right font-medium">Khả dụng tại thời điểm</th>
                <th className="py-1 font-medium">FEFO</th>
              </tr>
            </thead>
            <tbody>
              {preview.candidates.map((candidate) => (
                <tr key={candidate.lotId} className="border-t border-line">
                  <td className="py-1 pr-3 font-mono">{skuName(candidate.skuId)}</td>
                  <td className="py-1 pr-3">{candidate.lotCode}</td>
                  <td className="py-1 pr-3">{candidate.expiryDate ? `${formatDate(candidate.expiryDate)}${candidate.expired ? " (hết hạn)" : ""}` : "Không hạn"}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{formatQuantity(candidate.currentQty)}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{formatQuantity(candidate.availableAtTime)}</td>
                  <td className="py-1">{candidate.fefoRank ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[13px] text-muted">Xem trước chỉ để tham khảo; Backend tính lại và phân bổ khi ghi sổ, kết quả có thể khác.</p>
    </section>
  );
}
