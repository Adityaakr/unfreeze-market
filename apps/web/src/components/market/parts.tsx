import { NumberDrawer } from "@/components/risk/number-drawer";
import type { Provenance } from "@/lib/provenance";

export function Stat({
  value,
  label,
  note,
  provenance,
}: {
  value: string;
  label: string;
  note: string;
  provenance: Provenance;
}) {
  return (
    <div className="flex flex-col gap-2">
      <NumberDrawer
        provenance={provenance}
        className="t-num self-start text-left text-[40px] leading-none tracking-num text-ink md:text-[52px]"
      >
        {value}
      </NumberDrawer>
      <span className="t-body text-ink">{label}</span>
      <span className="text-[13px] leading-5 text-muted">{note}</span>
    </div>
  );
}

export function Ring({
  tag,
  value,
  title,
  children,
  provenance,
}: {
  tag: string;
  value: string;
  title: string;
  children: React.ReactNode;
  provenance: Provenance;
}) {
  return (
    <div className="flex h-full flex-col gap-4 rounded-card border border-line bg-white p-6 md:p-8">
      <span className="text-[14px] font-medium text-primary">{tag}</span>
      <NumberDrawer
        provenance={provenance}
        className="t-num self-start text-left text-[40px] leading-none tracking-num text-ink"
      >
        {value}
        <span className="text-[18px] text-muted"> a year</span>
      </NumberDrawer>
      <h3 className="text-[20px] leading-7 font-semibold tracking-heading text-ink">{title}</h3>
      <p className="text-[15px] leading-6 text-body text-pretty">{children}</p>
    </div>
  );
}
