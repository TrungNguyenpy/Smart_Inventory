import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LeaveDialog } from "@/components/form/form-parts";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push }) }));

function Harness({ dirty }: { dirty: boolean }) {
  const unsaved = useUnsavedChanges(dirty);
  return (
    <div>
      {/* Liên kết thô có chủ đích: kiểm tra chặn click trên thẻ a. `/skus` thành route thật từ 4.3b nên tắt quy tắc dùng Link. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/skus">Trong app</a>
      <a href="/skus" target="_blank">Tab mới</a>
      <a href="https://example.com/x">Ngoài app</a>
      <a href="#phan">Neo</a>
      <button onClick={() => unsaved.requestLeave("/suppliers")}>Hủy</button>
      <button onClick={unsaved.markSaved}>Đã lưu</button>
      <LeaveDialog pending={unsaved.pending} onStay={unsaved.stay} onLeave={unsaved.leave} />
    </div>
  );
}

beforeEach(() => nav.push.mockReset());

function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("cảnh báo rời form chưa lưu", () => {
  it("chưa đổi gì thì không cảnh báo và không chặn liên kết", () => {
    render(<Harness dirty={false} />);
    expect(unload()).toBe(false);
    let blockedByGuard = true;
    document.addEventListener("click", (event) => {
      blockedByGuard = event.defaultPrevented;
      event.preventDefault(); // jsdom không điều hướng thật
    });
    fireEvent.click(screen.getByRole("link", { name: "Trong app" }));
    expect(blockedByGuard).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(nav.push).toHaveBeenCalledWith("/suppliers");
  });

  it("đã đổi: beforeunload bị chặn", () => {
    render(<Harness dirty />);
    expect(unload()).toBe(true);
  });

  it("đã đổi: bấm liên kết nội bộ thì hỏi, ở lại thì không đi, rời đi thì đi", async () => {
    render(<Harness dirty />);
    expect(fireEvent.click(screen.getByRole("link", { name: "Trong app" }))).toBe(false);
    fireEvent.click(await screen.findByRole("button", { name: "Ở lại" }));
    expect(nav.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "Trong app" }));
    fireEvent.click(await screen.findByRole("button", { name: "Rời đi" }));
    expect(nav.push).toHaveBeenCalledWith("/skus");
  });

  it("không chặn liên kết ra ngoài, tab mới, neo, hay Ctrl+click", () => {
    render(<Harness dirty />);
    // Chuẩn bị: không để jsdom thực sự điều hướng.
    for (const name of ["Ngoài app", "Tab mới", "Neo"]) {
      const link = screen.getByRole("link", { name });
      link.addEventListener("click", (event) => event.preventDefault());
      const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
      link.dispatchEvent(event);
      expect(screen.queryByRole("alertdialog")).toBeNull();
    }
    const ctrl = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
    screen.getByRole("link", { name: "Trong app" }).addEventListener("click", (event) => event.preventDefault());
    screen.getByRole("link", { name: "Trong app" }).dispatchEvent(ctrl);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("nút Hủy khi đã đổi thì hỏi trước", async () => {
    render(<Harness dirty />);
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(nav.push).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Rời đi" }));
    expect(nav.push).toHaveBeenCalledWith("/suppliers");
  });

  it("đã lưu thì không hỏi nữa", () => {
    render(<Harness dirty />);
    fireEvent.click(screen.getByRole("button", { name: "Đã lưu" }));
    expect(unload()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(nav.push).toHaveBeenCalledWith("/suppliers");
  });
});
