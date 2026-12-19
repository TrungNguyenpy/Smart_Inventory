/** Trạng thái dùng chung để hover, focus, disabled giống nhau ở mọi control. */
export const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export const disabledState = "disabled:cursor-not-allowed disabled:opacity-55";

export const fieldControl = [
  "h-control w-full rounded-control border border-line-strong bg-surface px-2.5 text-ink",
  "placeholder:text-muted hover:border-muted disabled:bg-subtle disabled:hover:border-line-strong",
  "aria-invalid:border-danger",
  focusRing,
  disabledState,
].join(" ");

export const dialogOverlay = "fixed inset-0 z-40 bg-overlay";

export const dialogPanel = [
  "fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2",
  "overflow-y-auto rounded-panel border border-line bg-surface p-5 shadow-overlay sm:p-6",
].join(" ");
