"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { UnknownOutcome, type Verification } from "@/components/form/unknown-outcome";
import { useSession } from "@/components/session/session-provider";
import { SkuPicker } from "@/components/stock-write/sku-picker";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { asApiError } from "@/lib/api";
import { expectedDateProblem, todayVietnam, type ExpectedOrder } from "@/lib/expected-orders";
import { JsonNumber, stringifyExact } from "@/lib/exact-json";
import { classifyFailure, refreshRoleOnForbidden, splitErrors } from "@/lib/form/failure";
import { parseQuantityInput } from "@/lib/form/quantity";
import { formatDate, formatQuantity } from "@/lib/format";
import { withQuery } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import type { ApiError } from "@/lib/problem";
import { fetchExact, sendBody } from "@/lib/raw-fetch";
import { fetchSkuExact, skuKey, unitFactorText } from "@/lib/skus";
import { newIntent, prepareSend, settleFailure, type WriteIntent } from "@/lib/write-intent";

/** Dữ liệu có thể đã đổi sau khi ghi (gợi ý nhập, tồn dự kiến): đọc lại mọi thứ trừ `me`. */
const NOT_ME = { predicate: (query: { queryKey: readonly unknown[] }) => query.queryKey[0] !== "me" };

type Spec = {
  path: string;
  /** Nội dung chuẩn hóa để nhận ra "đã đổi nội dung" (không gồm `requestId`). */
  payload: Record<string, unknown>;
  /** Dựng đúng chuỗi thân request; số lượng đi bằng chữ số nguyên văn. */
  body: (requestId: string) => string;
};

/**
 * Một ý định ghi cho hộp thoại đơn đã đặt. Quy tắc (docs/28 mục 1.5, 6.4; docs/30):
 * - Mỗi hộp thoại giữ một `requestId`; gửi lại cùng nội dung dùng lại đúng `requestId` và đúng thân đã gửi.
 * - Bấm đúp bị chặn bằng khóa đồng bộ (`busy`) trước khi `pending` kịp cập nhật.
 * - Mất mạng, 5xx, 503: "chưa rõ kết quả" (khóa nội dung, phải Kiểm tra). 4xx rõ ràng: hiện lỗi, cho sửa.
 * - Dời ngày và đóng đơn không có `requestId` ở Backend (D5) nhưng tự idempotent: cùng ngày hoặc đơn đã đóng trả replay.
 */
function useOrderWrite(onDone: (order: ExpectedOrder) => void) {
  const { user } = useSession();
  const client = useQueryClient();
  const busy = useRef(false);
  const intent = useRef<WriteIntent>(newIntent());
  const sent = useRef<{ spec: Spec; fields: readonly string[] } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  const [unknown, setUnknown] = useState(false);

  async function send(spec: Spec, fields: readonly string[]) {
    if (busy.current) return;
    const prepared = prepareSend(intent.current, spec.payload);
    if (prepared.blocked) {
      setUnknown(true); // lần gửi trước chưa rõ kết quả: không gửi nội dung khác, phải Kiểm tra trước
      return;
    }
    busy.current = true;
    intent.current = prepared.intent;
    sent.current = { spec, fields };
    setPending(true);
    setGeneral(null);
    setFieldErrors({});
    setUnknown(false);
    try {
      const response = await sendBody<ExpectedOrder>(spec.path, spec.body(prepared.intent.requestId), { userId: user.id });
      intent.current = { ...intent.current, unresolved: false };
      void client.invalidateQueries(NOT_ME);
      onDone(response.data);
    } catch (caught) {
      intent.current = settleFailure(prepared, caught);
      const outcome = classifyFailure(caught);
      if (outcome === "unknown") {
        setUnknown(true);
      } else if (outcome === "rejected") {
        const failure = asApiError(caught);
        refreshRoleOnForbidden(client, caught);
        // Trạng thái hoặc quyền đã đổi: đọc lại để danh sách và nút khớp thực tế.
        if (failure.status === 404 || failure.status === 409 || failure.code === "PERMISSION_DENIED") void client.invalidateQueries(NOT_ME);
        const split = splitErrors(caught, fields);
        setFieldErrors(split.byField);
        setGeneral(split.general);
      }
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return {
    user,
    pending,
    unknown,
    fieldErrors,
    general,
    locked: pending || unknown,
    send,
    resend: () => {
      if (sent.current) void send(sent.current.spec, sent.current.fields);
    },
    clearFieldError: (name: string) => setFieldErrors((current) => (name in current ? Object.fromEntries(Object.entries(current).filter(([key]) => key !== name)) : current)),
  };
}

async function readOrder(id: number): Promise<ExpectedOrder> {
  return fetchExact<ExpectedOrder>(`/api/expected-orders/${id}`);
}

const NOT_PROVEN = "Chưa có bằng chứng đó là kết quả của lần gửi này, nên không thể khẳng định do bạn thực hiện.";

function Footer({ pending, locked, confirm, onClose }: { pending: boolean; locked: boolean; confirm: string; onClose: () => void }) {
  return (
    <div className="flex justify-end gap-2">
      <Button disabled={pending} onClick={onClose}>
        Đóng
      </Button>
      <Button type="submit" variant="primary" loading={pending} disabled={locked}>
        {confirm}
      </Button>
    </div>
  );
}

type Common = { onClose: () => void; onDone: (order: ExpectedOrder) => void };

// ---------------------------------------------------------------- tạo đơn

type CreateProps = Common & {
  /** Mở từ trang gợi ý: SKU đã chọn sẵn. */
  initialSku?: { id: number; label: string };
  hint?: string;
};

/** Ghi nhận đặt hàng (`POST /api/expected-orders`). Có `requestId` idempotency; SKU vô hiệu bị Backend từ chối. */
export function CreateOrderDialog({ initialSku, hint, onClose, onDone }: CreateProps) {
  const write = useOrderWrite(onDone);
  const [sku, setSku] = useState<{ id: number; label: string } | null>(initialSku ?? null);
  const [unitId, setUnitId] = useState("");
  const [qty, setQty] = useState("");
  const [date, setDate] = useState("");
  const [checked, setChecked] = useState(false);
  const today = todayVietnam();
  const exact = useQuery({
    queryKey: skuKey(sku?.id ?? 0),
    queryFn: ({ signal }) => fetchSkuExact(sku!.id, signal),
    enabled: sku !== null,
  });

  const quantity = parseQuantityInput(qty);
  const problems = {
    skuId: sku === null ? "Chọn SKU" : undefined,
    unitId: unitId === "" ? "Chọn đơn vị" : undefined,
    enteredQty: quantity.ok ? undefined : qty.trim() === "" ? "Nhập số lượng" : quantity.message,
    expectedDate: expectedDateProblem(date, today),
  };
  const show = (name: keyof typeof problems) => write.fieldErrors[name] ?? (checked ? problems[name] : undefined);

  async function verify(): Promise<Verification> {
    const found = await fetchExact<Page<ExpectedOrder>>(withQuery("/api/expected-orders", { status: "OPEN", skuId: sku?.id, size: 100 }));
    const mine = found.items.filter((order) => order.expectedDate === date && order.createdBy.id === write.user.id);
    if (mine.length > 0) {
      return {
        message: `Có ${mine.length} đơn đang mở cùng SKU và ngày dự kiến do tài khoản của bạn tạo (#${mine.map((order) => order.id).join(", #")}). ${NOT_PROVEN} Gửi lại bằng cùng mã yêu cầu là an toàn: nếu máy chủ đã ghi thì nhận lại đúng đơn đó, không tạo thêm.`,
        canResend: true,
      };
    }
    return {
      message: "Chưa thấy đơn nào khớp, nên chưa có bằng chứng lần gửi trước đã được ghi. Có thể gửi lại đúng nội dung cũ với cùng mã yêu cầu: nếu máy chủ đã nhận thì nhận lại đúng kết quả cũ, không tạo thêm.",
      canResend: true,
    };
  }

  function submit() {
    if (write.locked) return;
    setChecked(true);
    if (Object.values(problems).some((problem) => problem !== undefined) || !quantity.ok || sku === null) return;
    const literal = quantity.literal;
    const unit = Number(unitId);
    void write.send(
      {
        path: "/api/expected-orders",
        payload: { skuId: sku.id, unitId: unit, enteredQty: literal, expectedDate: date },
        body: (requestId) => stringifyExact({ requestId, skuId: sku.id, unitId: unit, enteredQty: new JsonNumber(literal), expectedDate: date }),
      },
      ["skuId", "unitId", "enteredQty", "expectedDate"],
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => (!next && !write.pending ? onClose() : undefined)}
      title="Ghi nhận đặt hàng"
      description="Ghi lại số lượng đã đặt và ngày dự kiến hàng về. Đơn đang mở được tính vào lượng đang đặt (O) của gợi ý nhập; đây không phải quy trình mua hàng."
    >
      <form
        noValidate
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <fieldset disabled={write.locked} className="grid min-w-0 gap-3">
          <SkuPicker
            label="SKU"
            selected={sku?.label ?? ""}
            error={show("skuId")}
            disabled={initialSku !== undefined}
            onSelect={(picked) => {
              setSku(picked ? { id: picked.id, label: `${picked.code} — ${picked.name}` } : null);
              setUnitId("");
              write.clearFieldError("skuId");
            }}
          />
          <Field label="Đơn vị" error={show("unitId")}>
            {(control) => (
              <Select {...control} value={unitId} onChange={(event) => setUnitId(event.target.value)}>
                <option value="">—</option>
                {exact.data?.sku.units.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.code} (× {formatQuantity(unitFactorText(exact.data, unit))})
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Số lượng đã đặt" hint={hint} error={show("enteredQty")}>
            {(control) => <Input {...control} inputMode="decimal" className="text-right tabular-nums" value={qty} onChange={(event) => setQty(event.target.value)} />}
          </Field>
          <Field label="Ngày dự kiến hàng về" hint={`Không trước hôm nay (${formatDate(today)}).`} error={show("expectedDate")}>
            {(control) => <Input {...control} type="date" min={today} value={date} onChange={(event) => setDate(event.target.value)} />}
          </Field>
        </fieldset>
        {write.general && <ErrorAlert error={write.general} />}
        {write.unknown && <UnknownOutcome verify={verify} onResend={write.resend} />}
        <Footer pending={write.pending} locked={write.locked} confirm="Ghi nhận" onClose={onClose} />
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- dời ngày

type OrderProps = Common & { order: ExpectedOrder };

/** Dời ngày dự kiến (`POST /api/expected-orders/{id}/reschedule`). Dời về đúng ngày cũ là replay, không ghi gì. */
export function RescheduleOrderDialog({ order, onClose, onDone }: OrderProps) {
  const write = useOrderWrite(onDone);
  const [date, setDate] = useState(order.expectedDate);
  const [checked, setChecked] = useState(false);
  const today = todayVietnam();
  // Đơn đã quá hạn có ngày cũ trước hôm nay: chỉ chặn khi ngày MỚI sai; chọn lại đúng ngày cũ vẫn là replay hợp lệ ở Backend.
  const problem = date === order.expectedDate ? undefined : expectedDateProblem(date, today);
  const shown = write.fieldErrors.expectedDate ?? (checked ? problem : undefined);

  async function verify(): Promise<Verification> {
    const current = await readOrder(order.id);
    if (current.status === "CLOSED") return { message: `Đơn #${order.id} đã đóng, không dời ngày được nữa.`, canResend: false };
    if (current.expectedDate === date) {
      return { message: `Đơn #${order.id} hiện đã có ngày dự kiến ${formatDate(date)}. ${NOT_PROVEN}`, canResend: false };
    }
    return { message: `Đơn #${order.id} vẫn có ngày dự kiến ${formatDate(current.expectedDate)}, nên chưa thấy lần gửi trước được ghi. Gửi lại cùng ngày là an toàn (dời về đúng ngày hiện tại không ghi gì thêm).`, canResend: true };
  }

  function submit() {
    if (write.locked) return;
    setChecked(true);
    if (problem) return;
    void write.send(
      {
        path: `/api/expected-orders/${order.id}/reschedule`,
        payload: { expectedDate: date },
        body: () => stringifyExact({ expectedDate: date }),
      },
      ["expectedDate"],
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => (!next && !write.pending ? onClose() : undefined)}
      title="Dời ngày dự kiến"
      description={`Đơn #${order.id} · ${order.sku.code} — ${order.sku.name}. Ngày hiện tại: ${formatDate(order.expectedDate)}.`}
    >
      <form
        noValidate
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <fieldset disabled={write.locked} className="grid min-w-0 gap-3">
          <Field label="Ngày dự kiến mới" hint={`Không trước hôm nay (${formatDate(today)}).`} error={shown}>
            {(control) => (
              <Input
                {...control}
                type="date"
                value={date}
                onChange={(event) => {
                  setDate(event.target.value);
                  write.clearFieldError("expectedDate");
                }}
              />
            )}
          </Field>
        </fieldset>
        {write.general && <ErrorAlert error={write.general} />}
        {write.unknown && <UnknownOutcome verify={verify} onResend={write.resend} />}
        <Footer pending={write.pending} locked={write.locked} confirm="Dời ngày" onClose={onClose} />
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- đóng đơn

/** Đóng đơn thủ công (`POST /api/expected-orders/{id}/close`). Không mở lại được; đơn đã đóng thì replay, không audit lần hai. */
export function CloseOrderDialog({ order, onClose, onDone }: OrderProps) {
  const write = useOrderWrite(onDone);

  async function verify(): Promise<Verification> {
    const current = await readOrder(order.id);
    if (current.status === "CLOSED") return { message: `Đơn #${order.id} hiện đã đóng. ${NOT_PROVEN}`, canResend: false };
    return { message: `Đơn #${order.id} vẫn đang mở, nên chưa thấy lần gửi trước được ghi. Gửi lại là an toàn: đóng đơn đã đóng không ghi gì thêm.`, canResend: true };
  }

  function submit() {
    if (write.locked) return;
    void write.send({ path: `/api/expected-orders/${order.id}/close`, payload: {}, body: () => "{}" }, []);
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => (!next && !write.pending ? onClose() : undefined)}
      title="Đóng đơn đã đặt"
      description={`Đơn #${order.id} · ${order.sku.code} — ${order.sku.name}. Đơn đóng không còn tính vào lượng đang đặt (O) và không mở lại được. Phiếu nhập đã gắn với đơn vẫn giữ nguyên.`}
    >
      <form
        noValidate
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {write.general && <ErrorAlert error={write.general} />}
        {write.unknown && <UnknownOutcome verify={verify} onResend={write.resend} />}
        <div className="flex justify-end gap-2">
          <Button disabled={write.pending} onClick={onClose}>
            Quay lại
          </Button>
          <Button type="submit" variant="danger" loading={write.pending} disabled={write.locked}>
            Đóng đơn
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

