"use client";

import type { SupplierOptionsState } from "@/components/catalog/use-supplier-options";
import { Select } from "@/components/ui/select";
import type { FieldControlProps } from "@/components/ui/field";

type Props = {
  control: FieldControlProps;
  options: SupplierOptionsState;
  /** Chuỗi id đang chọn ("" là không có nhà cung cấp). */
  value: string;
  /** NCC đang gắn với SKU lúc mở form: được giữ nguyên dù đã khóa hoặc chưa tải được tên. */
  currentId: number | null;
  disabled?: boolean;
  onChange: (value: string) => void;
};

/**
 * Chỉ nhà cung cấp đang hoạt động là chọn mới được (Backend từ chối NCC khóa khi gán mới).
 * NCC hiện tại của SKU luôn có mặt trong danh sách để lưu không làm mất liên kết (docs/45 mục 5.3).
 */
export function SupplierSelect({ control, options, value, currentId, disabled, onChange }: Props) {
  const active = options.items.filter((item) => item.active).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  const current = currentId === null ? null : (options.byId.get(currentId) ?? null);
  const keepCurrent = currentId !== null && !(current?.active ?? false);
  const currentLabel = currentId === null ? "" : current ? `${current.name} (ngừng hoạt động)` : `Nhà cung cấp #${currentId} (chưa tải được tên)`;

  return (
    <Select {...control} value={value} disabled={disabled || options.loading} onChange={(event) => onChange(event.target.value)}>
      <option value="">Không có nhà cung cấp</option>
      {keepCurrent && <option value={String(currentId)}>{currentLabel}</option>}
      {active.map((item) => (
        <option key={item.id} value={String(item.id)}>
          {item.name}
        </option>
      ))}
    </Select>
  );
}

/** Gợi ý dưới ô chọn theo trạng thái bảng tra. */
export function supplierHint(options: SupplierOptionsState): string {
  if (options.failed) return "Không tải được danh sách nhà cung cấp. Có thể giữ nguyên nhà cung cấp hiện tại.";
  if (options.loading) return "Đang tải danh sách nhà cung cấp…";
  if (!options.complete) return "Danh sách nhà cung cấp chưa đầy đủ (quá nhiều bản ghi). Chỉ chọn được trong phần đã tải.";
  return "Không bắt buộc. Chỉ nhà cung cấp đang hoạt động mới chọn mới được.";
}
