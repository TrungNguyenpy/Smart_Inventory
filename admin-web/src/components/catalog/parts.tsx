"use client";

import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CATALOG_KEY } from "@/lib/catalog";

/** Không có realtime: người dùng tự tải lại danh mục. */
export function CatalogRefreshButton() {
  const client = useQueryClient();
  const busy = useIsFetching({ queryKey: [CATALOG_KEY] }) > 0;
  return (
    <Button disabled={busy} aria-busy={busy || undefined} onClick={() => void client.invalidateQueries({ queryKey: [CATALOG_KEY] })}>
      <RefreshCw aria-hidden="true" size={14} />
      Làm mới
    </Button>
  );
}
