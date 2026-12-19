"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { RequireRole, LeaveDialog, Notice } from "@/components/form/form-parts";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/ui/error-alert";
import { ApiError, type FieldError } from "@/lib/problem";
import { readCsv, sendImport, ROW_LIMIT, type CsvPreview, type ImportKind, type ImportResult } from "@/lib/imports";
import { canOpenDocument, vietnamTime } from "@/lib/stock-write";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { isDefinitiveRejection } from "@/lib/write-intent";
import { uuid } from "@/lib/uuid";
import Link from "next/link";

const control = "rounded-control border border-line-strong bg-surface px-3 py-2";
function Errors({ errors }: { errors: FieldError[] }) {
  if (!errors.length) return null;
  return <div className="overflow-auto"><table aria-label="Lỗi CSV" className="w-full border-collapse text-left text-sm"><thead><tr><th className="p-2">Dòng</th><th className="p-2">Cột</th><th className="p-2">Lỗi</th></tr></thead><tbody>{errors.map((e, i) => <tr className="border-t border-line" key={i}><td className="p-2">{e.row ?? "—"}</td><td className="p-2">{e.field}</td><td className="p-2">{e.message}</td></tr>)}</tbody></table></div>;
}

export function ImportScreen() {
  const { user } = useSession();
  return <RequireRole allow={role => role !== "STAFF"} backHref="/" backLabel="Tổng quan"><ImportForm key={user.id} /></RequireRole>;
}

function ImportForm() {
  const { user } = useSession();
  const client = useQueryClient();
  const [kind, setKind] = useState<ImportKind>("skus");
  const [file, setFile] = useState<File | null>(null);
  const [csv, setCsv] = useState<CsvPreview | null>(null);
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [local, setLocal] = useState("");
  const [unknown, setUnknown] = useState(false);
  const [checked, setChecked] = useState(false);
  const [done, setDone] = useState<ImportResult | null>(null);
  const request = useRef<string | undefined>(undefined);
  const [requestLabel, setRequestLabel] = useState<string | undefined>(undefined);
  const busy = useRef(false);
  const generation = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const leave = useUnsavedChanges(Boolean(file && !done));
  const locked = pending || unknown || !!done;
  const invalidate = () => { setPreview(null); setConfirmed(false); setError(null); request.current = undefined; setRequestLabel(undefined); };
  const reset = () => {
    generation.current++;
    setFile(null); setCsv(null); setDate(""); setNote(""); setLocal(""); setUnknown(false); setChecked(false); setDone(null);
    invalidate(); if (input.current) input.current.value = "";
  };
  const choose = async (next: File | null) => {
    if (busy.current || unknown) return;
    const mine = ++generation.current;
    setFile(next); setCsv(null); setLocal(""); invalidate();
    if (!next) return;
    try {
      const data = await readCsv(next);
      if (mine !== generation.current) return;
      if (!data.rows.length || data.rows.length > ROW_LIMIT[kind]) throw new Error(`Cần từ 1 đến ${ROW_LIMIT[kind]} dòng dữ liệu.`);
      setCsv(data);
    } catch (e) { if (mine === generation.current) setLocal(e instanceof Error ? e.message : "Không đọc được file."); }
  };
  const submit = async (isPreview: boolean) => {
    if (busy.current || !file || !csv || done || (!isPreview && (unknown ? !checked || (kind === "skus" && !preview?.valid) : !preview?.valid || !confirmed))) return;
    const occurredAt = date ? vietnamTime(date) : undefined;
    if (date && !occurredAt) { setLocal("Thời điểm không hợp lệ."); return; }
    busy.current = true; setPending(true); setError(null); setLocal("");
    if (isPreview) { setPreview(null); setConfirmed(false); setChecked(false); }
    else if (kind === "openings") { request.current ??= uuid(); setRequestLabel(request.current); }
    try {
      const result = await sendImport(kind, isPreview, file, user.id, { occurredAt: occurredAt ?? undefined, note, requestId: request.current });
      if (isPreview) { setPreview(result); if (unknown) setChecked(true); }
      else {
        setDone(result); setUnknown(false); setChecked(false); setPreview(null);
        void client.invalidateQueries();
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) void client.invalidateQueries({ queryKey: ["me"] });
      setError(e instanceof ApiError ? e : new ApiError(0, "UNKNOWN", "Không xác nhận được kết quả từ máy chủ."));
      if (!isPreview) {
        if (unknown || !isDefinitiveRejection(e)) { setUnknown(true); setChecked(false); }
        else { invalidate(); setError(e instanceof ApiError ? e : null); }
      }
    } finally { busy.current = false; setPending(false); }
  };
  return <div className="grid gap-4">
    <h1 className="text-xl font-semibold">Import CSV</h1>
    <section className="grid gap-3 rounded-panel border border-line bg-surface p-4">
      <label className="grid gap-1 font-medium">Loại import
        <select className={control} value={kind} disabled={locked} onChange={e => { reset(); setKind(e.target.value as ImportKind); }}><option value="skus">Danh mục SKU</option><option value="openings">Tồn đầu</option></select>
      </label>
      <p className="text-muted">Tối đa 1 MB, {ROW_LIMIT[kind]} dòng. Lưu CSV UTF-8 hoặc Unicode Text trong Excel. Số thập phân dùng dấu chấm, không có dấu ngăn cách hàng nghìn.</p>
      <a className="text-accent underline" href={`/import-samples/${kind}.csv`} download>Tải file mẫu CSV</a>
      <label className="grid gap-1 font-medium">File CSV<input ref={input} className={control} type="file" accept=".csv,.txt,text/csv,text/plain" disabled={locked} onChange={e => void choose(e.target.files?.[0] ?? null)} /></label>
      {kind === "openings" && <>
        <p className="text-muted">Tạo SKU trước khi nhập tồn đầu. Ngày hết hạn: yyyy-MM-dd hoặc dd/MM/yyyy.</p>
        <label className="grid gap-1">Thời điểm tồn đầu (giờ Việt Nam, tùy chọn)<input className={control} type="datetime-local" disabled={locked} value={date} onChange={e => { setDate(e.target.value); invalidate(); }} /></label>
        <label className="grid gap-1">Ghi chú (tùy chọn)<textarea className={control} value={note} disabled={locked} onChange={e => { setNote(e.target.value); invalidate(); }} /></label>
      </>}
      {local && <p role="alert" className="text-danger">{local}</p>}
      {error && <><ErrorAlert error={error} /><Errors errors={error.errors} /></>}
      {csv && <div className="grid gap-2">
        <p>{csv.rows.length} dòng dữ liệu. Cuộn bảng để kiểm tra toàn bộ dữ liệu gốc.</p>
        {csv.warnings.length > 0 && <p role="status" className="text-warning">Có thể lỗi font tiếng Việt tại dòng {csv.warnings.join(", ")}. Hãy kiểm tra lại; hệ thống không tự sửa nội dung.</p>}
        <div className="max-h-[28rem] overflow-auto"><table aria-label="Dữ liệu CSV" className="w-full text-left text-sm"><thead><tr><th className="p-2">Dòng</th>{csv.header.map((h, i) => <th className="p-2" key={i}>{h}</th>)}</tr></thead><tbody>{csv.rows.map(r => <tr key={r.row} className="border-t border-line"><td className="p-2">{r.row}</td>{r.fields.map((f, i) => <td className="whitespace-pre-wrap p-2" key={i}>{f}</td>)}</tr>)}</tbody></table></div>
      </div>}
      {!done && !unknown && <div><Button loading={pending} disabled={!csv} onClick={() => void submit(true)}>Kiểm tra file</Button></div>}
      {preview && <><p role="status">{preview.valid ? `File hợp lệ: ${preview.rows} dòng.` : `File không hợp lệ: ${preview.errors.length} lỗi.`}</p><Errors errors={preview.errors} /></>}
      {preview?.valid && !unknown && !done && <><label className="flex items-center gap-2"><input type="checkbox" checked={confirmed} disabled={pending} onChange={e => setConfirmed(e.target.checked)} />Tôi đã kiểm tra dữ liệu và xác nhận ghi vào hệ thống.</label><div><Button variant="primary" loading={pending} disabled={!confirmed} onClick={() => void submit(false)}>Import chính thức</Button></div></>}
      {unknown && <section className="grid gap-2 rounded-panel border border-line p-3">
        <p role="alert">Chưa rõ lần import đã được ghi hay chưa. Không đổi file hoặc rời trang; kiểm tra trước khi gửi lại.</p>
        {requestLabel && <p>Mã yêu cầu: {requestLabel}</p>}
        <p>{kind === "openings" ? "Kiểm tra lại không chứng minh lần gửi trước đã ghi; gửi lại giữ nguyên mã yêu cầu và dữ liệu." : "Nếu mã SKU đã tồn tại, không thể xác định có phải lần import của bạn. Không gửi lại khi file không còn hợp lệ."}</p>
        <div className="flex flex-wrap gap-2"><Button loading={pending} onClick={() => void submit(true)}>Kiểm tra lại</Button><Button disabled={!checked || (kind === "skus" && !preview?.valid)} loading={pending} onClick={() => void submit(false)}>Gửi lại đúng nội dung cũ</Button></div>
        <p>Để đối soát ngoài trang, mở <Link className="text-accent underline" href={kind === "skus" ? "/skus" : "/documents"} target="_blank">danh sách {kind === "skus" ? "SKU" : "chứng từ"}</Link> trong tab mới.</p>
        <Button disabled={pending} onClick={() => { if (window.confirm("Chưa xác định kết quả. Bạn đã đối soát và muốn bỏ yêu cầu cũ?")) reset(); }}>Bỏ yêu cầu cũ</Button>
      </section>}
      {done && <><Notice>Import thành công: {done.created} dòng.{done.documentId ? ` Chứng từ #${done.documentId}.` : ""}</Notice><div className="flex gap-3"><Link className="text-accent underline" href={done.documentId && canOpenDocument(done.documentId) ? `/documents/${done.documentId}` : kind === "skus" ? "/skus" : "/documents"}>Xem kết quả</Link><Button onClick={reset}>Import file khác</Button></div></>}
    </section>
    <LeaveDialog pending={leave.pending} onStay={leave.stay} onLeave={leave.leave} />
  </div>;
}
