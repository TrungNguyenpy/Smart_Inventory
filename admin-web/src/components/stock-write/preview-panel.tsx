import type { ReactNode } from "react";
import type { Quantity } from "@/lib/exact-decode";
import { formatWithUnit, type BaseUnit } from "@/lib/format";

export type PreviewLine = { index: number; skuCode: string; unitCode: string; enteredQty: Quantity; baseQty: Quantity; baseUnit: BaseUnit };

/**
 * Bảng quy đổi do Backend trả. Chỉ định dạng từng số, không nhân. `extra` thêm cột riêng của loại phiếu,
 * `children` là cảnh báo riêng.
 */
export function PreviewPanel<L extends PreviewLine>({ lines, extra, children }: { lines: L[]; extra?: { header: string; cell: (line: L) => ReactNode }; children?: ReactNode }) {
  return (
    <section aria-label="Xem trước" className="grid gap-2 rounded-panel border border-line bg-surface p-3">
      <h2 className="font-semibold">Xem trước</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Dòng</th>
              <th className="py-1 pr-3 font-medium">SKU</th>
              <th className="py-1 pr-3 text-right font-medium">Nhập vào</th>
              <th className="py-1 pr-3 text-right font-medium">Quy đổi</th>
              {extra && <th className="py-1 font-medium">{extra.header}</th>}
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.index} className="border-t border-line">
                <td className="py-1 pr-3">{line.index + 1}</td>
                <td className="py-1 pr-3 font-mono">{line.skuCode}</td>
                <td className="py-1 pr-3 text-right tabular-nums">{formatWithUnit(line.enteredQty, line.unitCode)}</td>
                <td className="py-1 pr-3 text-right tabular-nums">{formatWithUnit(line.baseQty, line.baseUnit)}</td>
                {extra && <td className="py-1">{extra.cell(line)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {children}
      <p className="text-[13px] text-muted">Xem trước chỉ để tham khảo; Backend kiểm lại khi ghi sổ.</p>
    </section>
  );
}
