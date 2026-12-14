import type { ColumnDef } from "@tanstack/react-table";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable } from "@/components/data/data-table";
import { SearchInput } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { ApiError } from "@/lib/problem";

const replace = vi.fn();
let query = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/x",
  useSearchParams: () => new URLSearchParams(query),
}));

afterEach(() => {
  vi.useRealTimers();
  replace.mockReset();
});

// Dữ liệu chỉ dùng trong test.
type Row = { id: number; name: string };
const columns: ColumnDef<Row>[] = [{ accessorKey: "name", header: "Tên" }];
const page = { items: [{ id: 1, name: "một" }, { id: 2, name: "hai" }], page: 0, size: 2, totalItems: 3, totalPages: 2 };

function table(props: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) {
  const handlers = { onRetry: vi.fn(), onPageChange: vi.fn(), onRowOpen: vi.fn() };
  render(<DataTable label="Thử" columns={columns} page={page} getRowId={(row) => String(row.id)} loading={false} error={null} {...handlers} {...props} />);
  return handlers;
}

describe("DataTable", () => {
  it("bàn phím: mũi tên chuyển dòng, Enter mở", () => {
    const { onRowOpen } = table();
    const [, first, second] = screen.getAllByRole("row");
    first!.focus();
    fireEvent.keyDown(first!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second!, { key: "Enter" });
    expect(onRowOpen).toHaveBeenCalledWith(page.items[1]);
  });

  it("phân trang theo số liệu của server", () => {
    const { onPageChange } = table();
    expect(screen.getByText(/Trang 1\/2/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Trước" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Sau" }));
    expect(onPageChange).toHaveBeenCalledWith(1);
  });

  it("rỗng, lỗi và đang tải lần đầu", () => {
    table({ page: { ...page, items: [], totalItems: 0, totalPages: 0 } });
    expect(screen.getByText("Không có dữ liệu")).toBeTruthy();
    const { onRetry } = table({ page: undefined, error: new ApiError(502, "BACKEND_UNAVAILABLE", "Không kết nối được.") });
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(onRetry).toHaveBeenCalled();
    table({ page: undefined, loading: true });
    expect(screen.getAllByRole("table").at(-1)!.getAttribute("aria-busy")).toBe("true");
  });
});

describe("bộ lọc", () => {
  it("đổi bộ lọc thì ghi lên URL và về trang đầu", () => {
    query = "q=sua&page=3";
    const { result } = renderHook(() => useListParams(["q", "status"]));
    expect(result.current.values).toEqual({ q: "sua", status: "" });
    expect(result.current.page).toBe(3);
    result.current.setFilter("status", "OPEN");
    expect(replace).toHaveBeenLastCalledWith("/x?q=sua&status=OPEN", { scroll: false });
    result.current.reset();
    expect(replace).toHaveBeenLastCalledWith("/x", { scroll: false });
  });

  it("chờ 300 ms mới lọc, Esc xóa, phím / nhảy vào ô", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(<SearchInput label="Tìm" value="" onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>("Tìm");
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "sữa " } });
    act(() => vi.advanceTimersByTime(299));
    expect(onChange).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onChange).toHaveBeenLastCalledWith("sữa");
    fireEvent.keyDown(input, { key: "Escape" });
    act(() => vi.advanceTimersByTime(0));
    expect(onChange).toHaveBeenLastCalledWith("");
  });
});

describe("ô tìm kiếm khi URL cập nhật", () => {
  it("giữ dấu cách đang gõ, vẫn theo URL khi đổi từ bên ngoài", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const view = render(<SearchInput label="Tìm" value="" onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>("Tìm");
    fireEvent.change(input, { target: { value: "sữa " } });
    act(() => vi.advanceTimersByTime(300));
    view.rerender(<SearchInput label="Tìm" value="sữa" onChange={onChange} />);
    expect(input.value).toBe("sữa ");
    view.rerender(<SearchInput label="Tìm" value="" onChange={onChange} />);
    expect(input.value).toBe("");
  });
});
