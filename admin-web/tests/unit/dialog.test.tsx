import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";

const base = { open: true, title: "Xác nhận", description: "Mô tả", confirmLabel: "Đồng ý" };

describe("ConfirmDialog", () => {
  it("chỉ gọi onConfirm khi bấm xác nhận", async () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(<ConfirmDialog {...base} onConfirm={onConfirm} onOpenChange={onOpenChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    await userEvent.click(screen.getByRole("button", { name: "Đồng ý" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("không đóng được khi đang thực hiện", async () => {
    const onOpenChange = vi.fn();
    render(<ConfirmDialog {...base} pending onConfirm={vi.fn()} onOpenChange={onOpenChange} />);
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Hủy" })).toHaveProperty("disabled", true);
  });
});

describe("Dialog", () => {
  it("có tên và mô tả, đóng bằng phím Esc", async () => {
    const onOpenChange = vi.fn();
    render(
      <Dialog open title="Chi tiết" description="Nội dung phụ" onOpenChange={onOpenChange}>
        <p>Thân</p>
      </Dialog>,
    );
    expect(screen.getByRole("dialog", { name: "Chi tiết", description: "Nội dung phụ" })).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
