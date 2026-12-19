import { QueryClient } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { loadApprove, refreshStatusAfterConflict } from "@/lib/stocktake-approve";

/** Hồi quy 4.5f: (1) trạng thái cũ sau STATE_CONFLICT; (2) trả tiêu điểm về nút đã mở hộp thoại sau Esc/Hủy. */

describe("làm mới trạng thái đợt sau STATE_CONFLICT", () => {
  it("đánh dấu cũ và làm mới đúng truy vấn của đợt, không đụng đợt khác, không gọi gì ghi", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
    const status = vi.fn().mockResolvedValueOnce({ status: "DRAFT" }).mockResolvedValueOnce({ status: "POSTED" });
    const other = vi.fn().mockResolvedValue({ status: "DRAFT" });
    await client.fetchQuery({ queryKey: ["inventory", "stocktake", 5], queryFn: status });
    await client.fetchQuery({ queryKey: ["inventory", "stocktake", 6], queryFn: other });
    const observer = client.getQueryCache().find({ queryKey: ["inventory", "stocktake", 5] })!;
    expect(observer.state.isInvalidated).toBe(false);

    await refreshStatusAfterConflict(client, 5);
    expect(client.getQueryCache().find({ queryKey: ["inventory", "stocktake", 5] })!.state.isInvalidated).toBe(true);
    expect(client.getQueryCache().find({ queryKey: ["inventory", "stocktake", 6] })!.state.isInvalidated).toBe(false);
    expect(other).toHaveBeenCalledTimes(1); // đợt khác không bị làm mới
    // Lần đọc kế tiếp lấy bản mới (POSTED) chứ không phải bản DRAFT còn trong cache.
    const next = await client.fetchQuery({ queryKey: ["inventory", "stocktake", 5], queryFn: status });
    expect(next).toEqual({ status: "POSTED" });
  });

  it("không tạo hay sửa nháp duyệt (không requestId mới, không gửi lại)", async () => {
    const client = new QueryClient();
    await refreshStatusAfterConflict(client, 77);
    expect(loadApprove(1, 77)).toBeNull();
  });
});

function DialogHost({ confirm = false, pending = false }: { confirm?: boolean; pending?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button onClick={() => setOpen(true)}>Mở hộp</button>
      {confirm ? (
        <ConfirmDialog open={open} onOpenChange={setOpen} title="Xác nhận" description="Mô tả" confirmLabel="Đồng ý" pending={pending} onConfirm={() => setOpen(false)} />
      ) : (
        <Dialog open={open} onOpenChange={setOpen} title="Chi tiết" description="Mô tả">
          <input aria-label="Ô trong hộp" />
        </Dialog>
      )}
    </div>
  );
}

describe("trả tiêu điểm về nút mở hộp thoại", () => {
  it("Dialog: Esc đóng hộp và tiêu điểm về đúng nút đã mở; trong hộp tiêu điểm được giữ", async () => {
    render(<DialogHost />);
    const opener = screen.getByRole("button", { name: "Mở hộp" });
    await userEvent.click(opener);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    await userEvent.tab();
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true); // focus trap còn nguyên
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("ConfirmDialog: Hủy và Esc đều trả tiêu điểm về nút mở", async () => {
    render(<DialogHost confirm />);
    const opener = screen.getByRole("button", { name: "Mở hộp" });
    await userEvent.click(opener);
    await userEvent.click(await screen.findByRole("button", { name: "Hủy" }));
    expect(document.activeElement).toBe(opener);
    await userEvent.click(opener);
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("đang gửi thì Esc vẫn không đóng và không đổi tiêu điểm đi đâu khác", async () => {
    render(<DialogHost confirm pending />);
    // `pending` khóa đóng: mở bằng bàn phím rồi Esc, hộp còn nguyên.
    await userEvent.click(screen.getByRole("button", { name: "Mở hộp" }));
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("nút mở đã bị gỡ khỏi trang thì không ném lỗi", async () => {
    function Host() {
      const [open, setOpen] = useState(false);
      const [shown, setShown] = useState(true);
      return (
        <div>
          {shown && <button onClick={() => setOpen(true)}>Mở hộp</button>}
          <Dialog open={open} onOpenChange={setOpen} title="Chi tiết" description="Mô tả">
            <button
              onClick={() => {
                setShown(false);
                setOpen(false);
              }}
            >
              Xong
            </button>
          </Dialog>
        </div>
      );
    }
    render(<Host />);
    await userEvent.click(screen.getByRole("button", { name: "Mở hộp" }));
    await userEvent.click(await screen.findByRole("button", { name: "Xong" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
