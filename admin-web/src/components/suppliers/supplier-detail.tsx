"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import { CatalogRefreshButton } from "@/components/catalog/parts";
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
import { applySupplier, supplierKey, type Supplier } from "@/lib/catalog";
import { classifyFailure, refreshRoleOnForbidden } from "@/lib/form/failure";
import { canManageCatalog } from "@/lib/form/roles";
import type { ApiError } from "@/lib/problem";

const textOf = (target: boolean) => (target ? "Đã kích hoạt lại nhà cung cấp." : "Đã ngừng hoạt động nhà cung cấp.");

export function SupplierDetail({ supplierId }: { supplierId: number }) {
  const { user } = useSession();
  const client = useQueryClient();
  const { notice, setNotice } = useNotice();
  const busy = useRef(false);
  const [confirm, setConfirm] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [unknown, setUnknown] = useState<boolean | null>(null);
  const supplier = useQuery({
    queryKey: supplierKey(supplierId),
    queryFn: ({ signal }) => apiFetch<Supplier>(`/api/suppliers/${supplierId}`, { signal }),
  });

  const back = (
    <Link href="/suppliers" className="justify-self-start text-accent underline-offset-4 hover:underline">
      ← Nhà cung cấp
    </Link>
  );

  if (!supplier.data) {
    return (
      <div className="grid gap-3">
        {back}
        {supplier.error ? <ErrorState error={asApiError(supplier.error)} onRetry={() => void supplier.refetch()} /> : <LoadingState />}
      </div>
    );
  }

  const item = supplier.data;
  const manage = canManageCatalog(user.role);

  async function toggle(target: boolean) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    setUnknown(null);
    setNotice(null);
    try {
      const updated = await apiFetch<Supplier>(`/api/suppliers/${supplierId}/${target ? "activate" : "deactivate"}`, { method: "POST", userId: user.id });
      applySupplier(client, updated);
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
    const current = await apiFetch<Supplier>(`/api/suppliers/${supplierId}`);
    client.setQueryData(supplierKey(supplierId), current);
    if (current.active === target) {
      setUnknown(null);
      setNotice(`${textOf(target)} Xác nhận bằng cách đọc lại dữ liệu.`);
      return { message: "Đã thực hiện.", canResend: false };
    }
    return { message: `Nhà cung cấp vẫn đang ${current.active ? "hoạt động" : "ngừng hoạt động"}: thay đổi chưa được ghi. Có thể gửi lại.`, canResend: true };
  }

  return (
    <div className="grid gap-3">
      {back}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{item.name}</h1>
        {item.active ? <Badge tone="success">Đang hoạt động</Badge> : <Badge>Ngừng hoạt động</Badge>}
        <span className="ml-auto flex items-center gap-2">
          <CatalogRefreshButton />
          {manage && (
            <>
              <LinkButton href={`/suppliers/${supplierId}/edit`} variant="secondary">
                Sửa
              </LinkButton>
              <Button disabled={pending || unknown !== null} onClick={() => setConfirm(!item.active)}>
                {item.active ? "Ngừng hoạt động" : "Kích hoạt lại"}
              </Button>
            </>
          )}
        </span>
      </div>
      {notice && <Notice>{notice}</Notice>}
      {supplier.error && <ErrorState error={asApiError(supplier.error)} onRetry={() => void supplier.refetch()} />}
      {error && <ErrorAlert error={error} />}
      {unknown !== null && <UnknownOutcome verify={verify} onResend={() => void toggle(unknown)} />}
      <Facts
        label="Thông tin nhà cung cấp"
        items={[
          ["Tên", item.name],
          ["Thời gian giao", item.leadTimeDays === null ? "—" : `${item.leadTimeDays} ngày`],
          ["Trạng thái", item.active ? "Đang hoạt động" : "Ngừng hoạt động"],
        ]}
      />
      <Link href={`/skus?supplierId=${supplierId}`} className="justify-self-start text-accent underline-offset-4 hover:underline">
        SKU của nhà cung cấp này
      </Link>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => (open ? undefined : setConfirm(null))}
        title={confirm ? "Kích hoạt lại nhà cung cấp?" : "Ngừng hoạt động nhà cung cấp?"}
        description={
          confirm
            ? "Nhà cung cấp lại được gán cho SKU mới."
            : "Nhà cung cấp ngừng hoạt động không gán mới được cho SKU. SKU đang dùng nhà cung cấp này giữ nguyên liên kết."
        }
        confirmLabel={confirm ? "Kích hoạt lại" : "Ngừng hoạt động"}
        destructive={confirm === false}
        pending={pending}
        onConfirm={() => void toggle(confirm!)}
      />
    </div>
  );
}
