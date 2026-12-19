import { useQueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider, useSession } from "@/components/session/session-provider";
import { loadDraft, saveDraft } from "@/lib/draft-store";
import { newIntent } from "@/lib/write-intent";

vi.mock("@/lib/navigate", () => ({ hardNavigate: vi.fn() }));

/** S2 (4.5S): hạ xuống STAFF thì SessionProvider gỡ giá khỏi nháp ở mọi trang, giữ đối soát, không cho gửi lại. */
let role: "OWNER" | "MANAGER" | "STAFF";
let meId: number;
const sentBody = '{"requestId":"r1","lines":[{"skuId":5,"enteredQty":1,"unitCost":31.5}]}';
type D = { note: string; occurredAt: string; lines: { skuId: number; qty: string; unitCost: string }[] };
const data = (price: string, at = "2026-12-18T09:00"): D => ({ note: "ghi chú", occurredAt: at, lines: [{ skuId: 5, qty: "3", unitCost: price }] });

beforeEach(() => {
  sessionStorage.clear();
  role = "MANAGER";
  meId = 7;
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id: meId, username: "u", fullName: "U", role })));
});
afterEach(() => vi.unstubAllGlobals());

function Page() {
  const { user } = useSession();
  const client = useQueryClient();
  return (
    <div>
      <p>Vai trò: {user.role}</p>
      <button onClick={() => void client.invalidateQueries({ queryKey: ["me"] })}>Tải lại quyền</button>
    </div>
  );
}
const open = () =>
  render(
    <SessionProvider>
      <Page />
    </SessionProvider>,
  );
const reload = async () => await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Tải lại quyền" })));

describe("SessionProvider gỡ giá khi hạ xuống STAFF (S2)", () => {
  it("MANAGER hạ xuống STAFF ở trang không liên quan: gỡ giá cả hai nháp, giữ requestId và dòng hàng", async () => {
    const a = newIntent();
    const b = newIntent();
    saveDraft(7, "receipt", data("1,5"), a);
    saveDraft(7, "opening", data("2,5"), b);
    open();
    await screen.findByText("Vai trò: MANAGER");
    expect(loadDraft<D>(7, "receipt")!.data.lines[0]!.unitCost).toBe("1,5"); // MANAGER: không đụng

    role = "STAFF";
    await reload();
    await screen.findByText("Vai trò: STAFF");
    for (const [form, intent] of [["receipt", a], ["opening", b]] as const) {
      const d = loadDraft<D>(7, form)!;
      expect(d.data.lines[0]!.unitCost).toBe("");
      expect(d.data.occurredAt).toBe("");
      expect(d.data.lines[0]!.qty).toBe("3");
      expect(d.data.note).toBe("ghi chú");
      expect(d.intent.requestId).toBe(intent.requestId);
    }
  });

  it("yêu cầu chưa rõ kết quả: gỡ giá khỏi thân đã gửi, đánh dấu redacted, giữ requestId, không còn giá để gửi lại", async () => {
    const intent = { ...newIntent(), unresolved: true, sentPayload: sentBody };
    saveDraft(7, "receipt", data(""), intent, { body: sentBody, at: "t" });
    open();
    await screen.findByText("Vai trò: MANAGER");

    role = "STAFF";
    await reload();
    await screen.findByText("Vai trò: STAFF");
    const d = loadDraft<D>(7, "receipt")!;
    expect(d.sent!.redacted).toBe(true);
    expect(d.sent!.body).not.toContain("unitCost");
    expect(d.sent!.body).toContain('"requestId":"r1"');
    expect(d.intent.requestId).toBe(intent.requestId);
    expect(d.intent.unresolved).toBe(true);
    expect(d.intent.sentPayload).not.toContain("unitCost");
  });

  it("STAFF ngay từ lần tải đầu (nháp có giá còn sót): cũng được gỡ", async () => {
    role = "STAFF";
    saveDraft(7, "opening", data("9"), newIntent());
    open();
    await screen.findByText("Vai trò: STAFF");
    expect(loadDraft<D>(7, "opening")!.data.lines[0]!.unitCost).toBe("");
  });

  it("OWNER và MANAGER: không đụng nháp; STAFF không đụng nháp của tài khoản khác", async () => {
    saveDraft(7, "receipt", data("1,5"), newIntent());
    role = "OWNER";
    open();
    await screen.findByText("Vai trò: OWNER");
    expect(loadDraft<D>(7, "receipt")!.data.lines[0]!.unitCost).toBe("1,5");
    saveDraft(8, "receipt", data("4"), newIntent());
    role = "STAFF";
    await reload();
    await screen.findByText("Vai trò: STAFF");
    expect(loadDraft<D>(7, "receipt")!.data.lines[0]!.unitCost).toBe("");
    expect(loadDraft<D>(8, "receipt")!.data.lines[0]!.unitCost).toBe("4");
  });

  it("chạy lại khi vẫn là STAFF không ghi lại nháp đã sạch", async () => {
    role = "STAFF";
    saveDraft(7, "receipt", data("", ""), newIntent());
    const before = sessionStorage.getItem("si:draft:7:receipt");
    open();
    await screen.findByText("Vai trò: STAFF");
    await reload();
    expect(sessionStorage.getItem("si:draft:7:receipt")).toBe(before);
  });
});
