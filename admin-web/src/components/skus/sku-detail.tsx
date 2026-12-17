"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { CatalogRefreshButton } from "@/components/catalog/parts";
import { AddUnitDialog } from "@/components/skus/add-unit-dialog";
import { useSupplierOptions } from "@/components/catalog/use-supplier-options";
import { LinkButton, Notice, useNotice } from "@/components/form/form-parts";
import { UnknownOutcome, type Verification } from "@/components/form/unknown-outcome";
import { Facts } from "@/components/inventory/parts";
import { useSession } from "@/components/session/session-provider";
import { ErrorState, LoadingState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { apiFetch, asApiError } from "@/lib/api";
import { classifyFailure, refreshRoleOnForbidden } from "@/lib/form/failure";
import { canManageCatalog } from "@/lib/form/roles";
import { baseUnitLabel, formatQuantity } from "@/lib/format";
import type { ApiError } from "@/lib/problem";
import { applySku, fetchSkuExact, numberLabel, showNumber, skuKey, unitFactorText, type SkuDetail as Sku } from "@/lib/skus";

const textOf = (target: boolean) => (target ? "Đã kích hoạt lại SKU." : "Đã ngừng dùng SKU.");

const link = "text-accent underline-offset-4 hover:underline";

export function SkuDetail({ skuId }: { skuId: number }) {
  const { user } = useSession();
  const client = useQueryClient();
  const suppliers = useSupplierOptions();
  const { notice, setNotice } = useNotice();
  // `useNotice` gỡ tham số khỏi URL sau lần hiện đầu: nhớ lại SKU vừa tạo để nhắc về đơn vị quy đổi.
  const search = useSearchParams();
  const [justCreated] = useState(() => search.get("notice") === "created");
  const busy = useRef(false);
  const [confirm, setConfirm] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [unknown, setUnknown] = useState<boolean | null>(null);
  const [addingUnit, setAddingUnit] = useState(false);
  const sku = useQuery({ queryKey: skuKey(skuId), queryFn: ({ signal }) => fetchSkuExact(skuId, signal) });

  const back = (
    <Link href="/skus" className={`justify-self-start ${link}`}>
      ← SKU
    </Link>
  );

  if (!sku.data) {
    return (
      <div className="grid gap-3">
        {back}
        {sku.error ? <ErrorState error={asApiError(sku.error)} onRetry={() => void sku.refetch()} /> : <LoadingState />}
      </div>
    );
  }

  const exact = sku.data;
  const item: Sku = exact.sku;
  const manage = canManageCatalog(user.role);
  const unit = item.baseUnit;
  const supplier = item.supplierId === null ? null : (suppliers.byId.get(item.supplierId) ?? null);

  async function toggle(target: boolean) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    setUnknown(null);
    setNotice(null);
    try {
      const updated = await apiFetch<Sku>(`/api/skus/${skuId}/${target ? "activate" : "deactivate"}`, { method: "POST", userId: user.id });
      applySku(client, updated);
      setNotice(textOf(target));
    } catch (caught) {
      const outcome = classifyFailure(caught);
      if (outcome === "rejected") {
        refreshRoleOnForbidden(client, caught);
        setError(asApiError(caught));
      } else if (outcome === "unknown") setUnknown(target);
    } finally {
      setConfirm(null);
      busy.current = false;
      setPending(false);
    }
  }

  async function verify(): Promise<Verification> {
    const target = unknown!;
    const current = await fetchSkuExact(skuId);
    client.setQueryData(skuKey(skuId), current);
    if (current.sku.active === target) {
      setUnknown(null);
      setNotice(`${textOf(target)} Xác nhận bằng cách đọc lại dữ liệu.`);
      return { message: "Đã thực hiện.", canResend: false };
    }
    return { message: `SKU vẫn đang ${current.sku.active ? "được dùng" : "ngừng dùng"}: thay đổi chưa được ghi. Có thể gửi lại.`, canResend: true };
  }

  const leadTime =
    item.leadTimeDays !== null ? `${item.leadTimeDays} ngày` : supplier?.leadTimeDays != null ? `Theo nhà cung cấp (${supplier.leadTimeDays} ngày)` : "Theo nhà cung cấp";

  return (
    <div className="grid gap-3">
      {back}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">
          {item.code} · {item.name}
        </h1>
        {item.active ? <Badge tone="success">Đang dùng</Badge> : <Badge>Ngừng dùng</Badge>}
        <span className="ml-auto flex items-center gap-2">
          <CatalogRefreshButton />
          {manage && (
            <>
              <LinkButton href={`/skus/${skuId}/edit`} variant="secondary">
                Sửa
              </LinkButton>
              <Button disabled={pending || unknown !== null} onClick={() => setConfirm(!item.active)}>
                {item.active ? "Ngừng dùng" : "Kích hoạt lại"}
              </Button>
            </>
          )}
        </span>
      </div>
      {notice && <Notice>{notice}</Notice>}
      {justCreated && <p className="text-[13px] text-muted">SKU mới chỉ có đơn vị gốc. Dùng nút Thêm đơn vị để thêm đơn vị quy đổi (thùng, hộp...).</p>}
      {exact.inexact.length > 0 && (
        <p role="alert" className="rounded-panel border border-danger px-3 py-2 text-[13px]">
          {exact.inexact.map(numberLabel).join(", ")}: giá trị vượt phạm vi chính xác của giao diện (15 chữ số). Hiển thị theo đúng văn bản gốc, nhưng không thể sửa SKU này ở đây.
        </p>
      )}
      {sku.error && <ErrorState error={asApiError(sku.error)} onRetry={() => void sku.refetch()} />}
      {error && <ErrorAlert error={error} />}
      {unknown !== null && <UnknownOutcome verify={verify} onResend={() => void toggle(unknown)} />}

      <Facts
        label="Thông tin chung"
        items={[
          ["Mã SKU", item.code],
          ["Tên", item.name],
          ["Nhóm hàng", item.category ?? "—"],
          ["Đơn vị gốc", baseUnitLabel(unit)],
          ["Theo dõi hạn dùng", item.trackExpiry ? "Có" : "Không"],
          [
            "Nhà cung cấp",
            item.supplierId === null ? (
              "—"
            ) : (
              <Link href={`/suppliers/${item.supplierId}`} className={link}>
                {supplier ? `${supplier.name}${supplier.active ? "" : " (ngừng hoạt động)"}` : `#${item.supplierId}`}
              </Link>
            ),
          ],
          ["Trạng thái", item.active ? "Đang dùng" : "Ngừng dùng"],
        ]}
      />
      <Facts
        label="Thông số bổ sung hàng"
        items={[
          ["Tồn tối thiểu", showNumber(exact, "minStock", unit)],
          ["Thời gian giao", leadTime],
          ["Chu kỳ rà soát", `${item.reviewDays} ngày`],
          ["Tồn an toàn", `${item.safetyDays} ngày`],
          ["Cảnh báo cận hạn", `${item.expiryWarnDays} ngày`],
          ["Hạn dùng", item.shelfLifeDays === null ? "—" : `${item.shelfLifeDays} ngày`],
          ["Mức tiêu thụ thủ công", showNumber(exact, "manualDailyUsage", unit)],
          ["Quy cách đặt hàng", showNumber(exact, "orderPackQty", unit)],
          ["Đặt tối thiểu (MOQ)", showNumber(exact, "moqQty", unit)],
        ]}
      />
      <section aria-label="Đơn vị tính" className="grid gap-1 rounded-panel border border-line bg-surface px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[13px] font-semibold text-muted">Đơn vị tính</h2>
          {manage && (
            <Button size="sm" onClick={() => setAddingUnit(true)}>
              Thêm đơn vị
            </Button>
          )}
        </div>
        <ul className="grid gap-0.5">
          {item.units.map((entry) => (
            <li key={entry.id}>
              {entry.factor === 1 ? (
                <>
                  <span className="font-medium">{baseUnitLabel(unit)}</span> <Badge>Đơn vị gốc</Badge>
                </>
              ) : (
                <>
                  1 {entry.code} = {formatQuantity(unitFactorText(exact, entry))} {baseUnitLabel(unit)}
                </>
              )}
            </li>
          ))}
        </ul>
      </section>
      <nav aria-label="Liên kết liên quan" className="flex flex-wrap gap-4">
        <Link href={`/inventory/${skuId}`} className={link}>
          Tồn kho
        </Link>
        <Link href={`/documents?skuId=${skuId}`} className={link}>
          Chứng từ
        </Link>
        <Link href={`/alerts?skuId=${skuId}`} className={link}>
          Cảnh báo
        </Link>
      </nav>

      {manage && <AddUnitDialog open={addingUnit} onOpenChange={setAddingUnit} skuId={skuId} exact={exact} userId={user.id} onDone={setNotice} />}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => (open ? undefined : setConfirm(null))}
        title={confirm ? "Kích hoạt lại SKU?" : "Ngừng dùng SKU?"}
        description={
          confirm
            ? "SKU lại được dùng để nhập kho, đặt hàng và được xét khi gợi ý nhập."
            : "SKU ngừng dùng không nhập kho và không đặt hàng được và không được xét khi gợi ý nhập. Tồn kho hiện có vẫn hiển thị với nhãn Ngừng dùng."
        }
        confirmLabel={confirm ? "Kích hoạt lại" : "Ngừng dùng"}
        destructive={confirm === false}
        pending={pending}
        onConfirm={() => void toggle(confirm!)}
      />
    </div>
  );
}
