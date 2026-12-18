import { formatDate, formatQuantity, formatWithUnit } from "@/lib/format";
import type { WastePreview } from "@/lib/waste-preview";
import { ShortageList } from "./issue-preview-panel";

/** Bản xem trước hủy hàng do Backend tính: đúng lô đã chọn, quy đổi, thiếu hàng. Web không tự tính. */
export function WastePreviewPanel({ preview }: { preview: WastePreview }) {
  return (
    <section aria-label="Xem trước" className="grid gap-2 rounded-panel border border-line bg-surface p-3">
      <h2 className="font-semibold">Xem trước</h2>
      {preview.feasible ? (
        <div className="overflow-x-auto">
          <table aria-label="Lô hủy" className="w-full text-[13px]">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 pr-3 font-medium">Dòng</th>
                <th className="py-1 pr-3 font-medium">SKU</th>
                <th className="py-1 pr-3 font-medium">Lô</th>
                <th className="py-1 pr-3 font-medium">Hạn dùng</th>
                <th className="py-1 pr-3 text-right font-medium">Hủy</th>
                <th className="py-1 text-right font-medium">Quy đổi</th>
              </tr>
            </thead>
            <tbody>
              {preview.lines.map((line, at) => (
                <tr key={at} className="border-t border-line">
                  <td className="py-1 pr-3">{line.index + 1}</td>
                  <td className="py-1 pr-3 font-mono">{line.skuCode}</td>
                  <td className="py-1 pr-3">{line.lotCode}</td>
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
            Không đủ tồn để hủy. Không thể ghi sổ cho tới khi sửa số lượng hoặc lô và xem trước lại.
          </p>
          <ShortageList items={preview.shortages} />
        </>
      )}
      {preview.lots.length > 0 && (
        <div className="overflow-x-auto">
          <table aria-label="Tồn của lô đã chọn" className="w-full text-[13px]">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 pr-3 font-medium">Lô</th>
                <th className="py-1 pr-3 font-medium">Hạn dùng</th>
                <th className="py-1 pr-3 text-right font-medium">Tồn hiện tại</th>
                <th className="py-1 text-right font-medium">Khả dụng tại thời điểm</th>
              </tr>
            </thead>
            <tbody>
              {preview.lots.map((lot) => (
                <tr key={lot.lotId} className="border-t border-line">
                  <td className="py-1 pr-3">{lot.lotCode}</td>
                  <td className="py-1 pr-3">{lot.expiryDate ? `${formatDate(lot.expiryDate)}${lot.expired ? " (hết hạn)" : ""}` : "Không hạn"}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{formatQuantity(lot.currentQty)}</td>
                  <td className="py-1 text-right tabular-nums">{formatQuantity(lot.availableAtTime)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[13px] text-muted">Xem trước chỉ để tham khảo; Backend tính lại tồn khi ghi sổ, kết quả có thể khác.</p>
    </section>
  );
}
