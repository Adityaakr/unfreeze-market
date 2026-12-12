import { MockIcon } from "@/components/mocks/mock-chrome";

/** Template feature-card icon tile: 40px, white, hairline border, purple glyph. */
export function JobIcon({ name }: { name: Parameters<typeof MockIcon>[0]["name"] }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-[10px] border border-line bg-white text-primary shadow-[0_1px_2px_rgba(12,12,12,0.06)]">
      <MockIcon name={name} className="size-5" />
    </span>
  );
}
