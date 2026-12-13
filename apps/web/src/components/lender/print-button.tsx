"use client";

export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex h-9 items-center rounded-[11px] bg-paper px-3.5 text-[13px] font-medium text-night"
    >
      Print or save PDF
    </button>
  );
}
