"use client";

import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export type Conflict = { label: string; yours: string; current: string };

type Props = {
  open: boolean;
  conflicts: Conflict[];
  /** Đang đọc lại và gửi. */
  pending: boolean;
  onReload: () => void;
  onOverwrite: () => void;
  onCancel: () => void;
};

/**
 * Dữ liệu đã đổi kể từ lúc mở form. Backend chưa có version nên đây chỉ là biện pháp giảm nguy cơ ghi đè,
 * không bảo đảm tuyệt đối: một thay đổi xảy ra giữa lần đọc lại và lúc gửi vẫn có thể bị ghi đè (docs/43 mục 3.5).
 */
export function ConcurrencyDialog({ open, conflicts, pending, onReload, onOverwrite, onCancel }: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next || pending ? undefined : onCancel())}
      title="Dữ liệu đã được thay đổi"
      description="Có người khác đã sửa bản ghi này sau khi bạn mở form. So sánh rồi chọn cách xử lý."
      dismissible={!pending}
    >
      <table aria-label="Giá trị khác nhau" className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="text-left text-muted">
            <th scope="col" className="py-1 pr-2 font-medium">Trường</th>
            <th scope="col" className="py-1 pr-2 font-medium">Bạn nhập</th>
            <th scope="col" className="py-1 font-medium">Hiện tại</th>
          </tr>
        </thead>
        <tbody>
          {conflicts.map((item) => (
            <tr key={item.label} className="border-t border-line align-top">
              <th scope="row" className="py-1 pr-2 text-left font-medium">{item.label}</th>
              <td className="py-1 pr-2 break-words">{item.yours}</td>
              <td className="py-1 break-words">{item.current}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-[13px] text-muted">
        Ghi đè sẽ thay giá trị hiện tại bằng nội dung bạn nhập. Hệ thống đọc lại ngay trước khi gửi; nếu dữ liệu lại vừa đổi, hộp này hiện lại.
      </p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button disabled={pending} onClick={onCancel}>Quay lại form</Button>
        <Button disabled={pending} onClick={onReload}>Tải lại dữ liệu hiện tại</Button>
        <Button variant="danger" loading={pending} onClick={onOverwrite}>Ghi đè bằng nội dung của tôi</Button>
      </div>
    </Dialog>
  );
}
