import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DateFilter, FilterBar, SearchInput } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";

/**
 * B12: các lần ghi bộ lọc lên URL liên tiếp, phản hồi đến muộn hoặc sai thứ tự, Back/Forward, "Xóa lọc" rồi nhập ngay.
 * URL giả lập là một kho ngoài: `router.replace` chỉ ghi nhận, test quyết định lúc nào URL thật sự đổi (như Next.js).
 */
const store = {
  path: "/x",
  query: "",
  listeners: new Set<() => void>(),
  calls: [] as string[],
  queue: [] as string[],
  auto: true,
  set(path: string, query: string) {
    this.path = path;
    this.query = query;
    act(() => this.listeners.forEach((listener) => listener()));
  },
  land(url: string) {
    const [path, query = ""] = url.split("?");
    this.set(path!, query);
  },
};

function subscribe(listener: () => void) {
  store.listeners.add(listener);
  return () => void store.listeners.delete(listener);
}
const snapshotQuery = () => store.query;
const snapshotPath = () => store.path;

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: (url: string) => {
      store.calls.push(url);
      if (store.auto) store.land(url);
      else store.queue.push(url);
    },
  }),
  usePathname: () => useSyncExternalStore(subscribe, snapshotPath, snapshotPath),
  useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, snapshotQuery, snapshotQuery)),
}));

beforeEach(() => {
  store.path = "/x";
  store.query = "";
  store.calls = [];
  store.queue = [];
  store.auto = true;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const KEYS = ["q", "role"] as const;
const hook = () => renderHook(() => useListParams(KEYS));

describe("useListParams: ghi liên tiếp (B12)", () => {
  it("Xóa lọc rồi nhập ngay giá trị mới thì bộ lọc cũ không sống lại", () => {
    store.query = "q=cu&role=OWNER";
    store.auto = false;
    const { result } = hook();
    act(() => {
      result.current.reset();
      result.current.setFilter("q", "moi");
    });
    expect(store.calls).toEqual(["/x", "/x?q=moi"]);
    expect(store.calls.some((url) => url.includes("role"))).toBe(false);
  });

  it("nhiều lần ghi liên tiếp khi URL chưa về: mỗi lần giữ kết quả của lần trước", () => {
    store.auto = false;
    const { result } = hook();
    act(() => {
      result.current.setFilter("q", "a");
      result.current.setFilter("role", "STAFF");
      result.current.setPage(2);
      result.current.setFilter("q", "b");
    });
    expect(store.calls).toEqual(["/x?q=a", "/x?q=a&role=STAFF", "/x?q=a&role=STAFF&page=2", "/x?q=b&role=STAFF"]);
  });

  it("phản hồi đến đúng thứ tự: kết thúc ở giá trị cuối và ghi tiếp dựa trên URL thật", () => {
    store.auto = false;
    const { result } = hook();
    act(() => {
      result.current.setFilter("q", "a");
      result.current.setFilter("role", "STAFF");
    });
    store.land(store.queue[0]!);
    store.land(store.queue[1]!);
    expect(result.current.values).toEqual({ q: "a", role: "STAFF" });
    act(() => result.current.setFilter("q", "c"));
    expect(store.calls.at(-1)).toBe("/x?q=c&role=STAFF");
  });

  it("phản hồi đến muộn (lần ghi cũ về sau lần ghi mới): lần ghi mới nhất vẫn là ý định hiện tại", () => {
    store.auto = false;
    const { result } = hook();
    act(() => {
      result.current.setFilter("q", "a");
      result.current.setFilter("role", "STAFF");
    });
    // Chỉ phản hồi của lần ghi đầu về, lần ghi thứ hai chưa về: ghi tiếp vẫn dựng từ lần thứ hai.
    store.land(store.queue[0]!);
    act(() => result.current.setFilter("q", "c"));
    expect(store.calls.at(-1)).toBe("/x?q=c&role=STAFF");
  });

  it("phản hồi sai thứ tự không làm mất lần ghi mới nhất", () => {
    store.auto = false;
    const { result } = hook();
    act(() => {
      result.current.setFilter("q", "a");
      result.current.setFilter("q", "ab");
    });
    store.land(store.queue[1]!);
    store.land(store.queue[0]!);
    act(() => result.current.setFilter("role", "OWNER"));
    // Sau khi URL thật dừng ở "q=a" (phản hồi muộn đến cuối), ghi tiếp dựa vào URL thật, không dùng trạng thái chờ cũ.
    expect(store.calls.at(-1)).toBe("/x?q=a&role=OWNER");
  });

  it("Back/Forward: URL đổi sang giá trị lạ thì bỏ trạng thái chờ và theo URL", () => {
    store.auto = false;
    const { result } = hook();
    act(() => result.current.setFilter("q", "a"));
    store.set("/x", "q=trang-truoc&role=MANAGER");
    expect(result.current.values).toEqual({ q: "trang-truoc", role: "MANAGER" });
    act(() => result.current.setFilter("q", "moi"));
    expect(store.calls.at(-1)).toBe("/x?q=moi&role=MANAGER");
  });

  it("Xóa lọc khi URL không đổi: không gọi router.replace và không để lại trạng thái chờ", () => {
    const { result } = hook();
    act(() => result.current.reset());
    expect(store.calls).toEqual([]);
    store.set("/x", "q=do-ben-ngoai");
    act(() => result.current.setFilter("role", "STAFF"));
    expect(store.calls).toEqual(["/x?q=do-ben-ngoai&role=STAFF"]);
  });

  it("đổi trang rồi quay lại: trạng thái chờ không rò sang trang khác", () => {
    store.auto = false;
    const { result } = hook();
    act(() => result.current.setFilter("q", "a")); // ghi, nhưng URL không bao giờ về
    store.set("/y", "");
    store.set("/x", "");
    act(() => result.current.setFilter("role", "STAFF"));
    expect(store.calls.at(-1)).toBe("/x?role=STAFF");
  });

  it("lần ghi không bao giờ về (bị hủy) hết hạn sau 2 giây, rồi dựa vào URL thật", () => {
    store.auto = false;
    const { result } = hook();
    act(() => result.current.setFilter("q", "a"));
    act(() => void vi.advanceTimersByTime(2500));
    act(() => result.current.setFilter("role", "STAFF"));
    expect(store.calls.at(-1)).toBe("/x?role=STAFF");
  });

  it("gỡ hook khi còn chờ: không lỗi, hook mới bắt đầu sạch", () => {
    store.auto = false;
    const first = hook();
    act(() => first.result.current.setFilter("q", "a"));
    first.unmount();
    store.set("/x", "");
    const second = hook();
    act(() => second.result.current.setFilter("role", "STAFF"));
    expect(store.calls.at(-1)).toBe("/x?role=STAFF");
  });
});

function Bar({ onReset }: { onReset?: () => void }) {
  const params = useListParams(KEYS);
  return (
    <FilterBar
      active={params.active}
      onReset={() => {
        params.reset();
        onReset?.();
      }}
    >
      <SearchInput label="Tìm" value={params.values.q} onChange={(value) => params.setFilter("q", value)} />
      <DateFilter label="Từ" value={params.values.role} onChange={(value) => params.setFilter("role", value)} />
    </FilterBar>
  );
}

const box = () => screen.getByRole("searchbox", { name: "Tìm" }) as HTMLInputElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("SearchInput: tiếng vọng và thay đổi từ bên ngoài (B12)", () => {
  it("URL đổi từ bên ngoài khi đang chờ gõ thì hủy lần gõ cũ", () => {
    render(<Bar />);
    type("abc");
    store.set("/x", "q=khac");
    wait(500);
    expect(store.calls).toEqual([]);
    expect(box().value).toBe("khac");
  });

  it("tiếng vọng đến muộn không làm mất chữ gõ tiếp", () => {
    store.auto = false;
    render(<Bar />);
    type("ab");
    wait(300); // gửi "ab"
    type("abc"); // gõ tiếp trước khi URL về
    store.land(store.queue[0]!); // tiếng vọng "ab"
    expect(box().value).toBe("abc");
    wait(300);
    expect(store.calls).toEqual(["/x?q=ab", "/x?q=abc"]);
    store.land(store.queue[1]!);
    expect(box().value).toBe("abc");
  });

  it("tiếng vọng sai thứ tự không đẩy ô về giá trị cũ", () => {
    store.auto = false;
    render(<Bar />);
    type("a");
    wait(300);
    type("ab");
    wait(300);
    store.land(store.queue[1]!);
    store.land(store.queue[0]!);
    expect(box().value).toBe("ab");
  });

  it("Xóa lọc rồi gõ ngay: lần gõ cũ không ghi lại, URL chỉ có giá trị mới", () => {
    store.query = "q=cu&role=2026-01-01";
    render(<Bar />);
    expect(box().value).toBe("cu");
    type("cu-sua");
    fireEvent.click(screen.getByRole("button", { name: "Xóa lọc" }));
    expect(box().value).toBe("");
    type("moi");
    wait(500);
    expect(store.query).toBe("q=moi");
    expect(store.calls.at(-1)).toBe("/x?q=moi");
  });

  it("Xóa lọc rồi gõ ngay TRƯỚC khi URL kịp về: chữ gõ mới không bị hủy khi URL xóa lọc đến muộn", () => {
    store.query = "q=cu&role=2026-01-01";
    store.auto = false;
    render(<Bar />);
    fireEvent.click(screen.getByRole("button", { name: "Xóa lọc" }));
    type("moi"); // URL chưa về
    store.land(store.queue[0]!); // "/x": q và role về rỗng
    expect(box().value).toBe("moi");
    wait(400);
    expect(store.calls.at(-1)).toBe("/x?q=moi");
    store.land(store.queue[1]!);
    expect(box().value).toBe("moi");
    expect(store.query).toBe("q=moi");
  });

  it("rời trang khi đang chờ gõ: bộ đếm bị hủy, không ghi URL sau khi gỡ", () => {
    const view = render(<Bar />);
    type("abc");
    view.unmount();
    wait(500);
    expect(store.calls).toEqual([]);
  });

  it("gõ liên tục có độ trễ giữ trọn giá trị cuối", () => {
    render(<Bar />);
    for (const text of ["a", "ab", "abc"]) {
      type(text);
      wait(350);
    }
    expect(box().value).toBe("abc");
    expect(store.query).toBe("q=abc");
  });
});

describe("DateFilter: thay đổi từ bên ngoài (B12)", () => {
  const date = () => screen.getByLabelText("Từ") as HTMLInputElement;

  it("URL đổi từ bên ngoài khi đang chờ thì hủy lần chọn cũ", () => {
    render(<Bar />);
    fireEvent.change(date(), { target: { value: "2026-05-05" } });
    store.set("/x", "role=2026-01-01");
    wait(600);
    expect(store.calls).toEqual([]);
    expect(date().value).toBe("2026-01-01");
  });

  it("tiếng vọng của chính ô không ghi đè lần chọn mới hơn", () => {
    store.auto = false;
    render(<Bar />);
    fireEvent.change(date(), { target: { value: "2026-05-05" } });
    wait(400);
    fireEvent.change(date(), { target: { value: "2026-06-06" } });
    store.land(store.queue[0]!);
    expect(date().value).toBe("2026-06-06");
  });
});
