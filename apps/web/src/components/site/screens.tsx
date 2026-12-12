import Link from "next/link";
import { Reveal } from "@/components/ui/reveal";
import { SectionHeader } from "@/components/ui/section";
import { MockIcon } from "@/components/mocks/mock-chrome";
import { SCREENS } from "./nav-links";

const ICON: Record<string, Parameters<typeof MockIcon>[0]["name"]> = {
  Desk: "desk",
  Position: "position",
  Fix: "fix",
  Cover: "cover",
  Lender: "lender",
  Replay: "replay",
};

const DETAIL: Record<string, string> = {
  Desk: "One row per collateral asset: oracle price, last update, shadow price with its band, gap, source mix and countdowns.",
  Position:
    "Collateral and debt, health now and at shadow, the liquidation price on a ladder, odds at each checkpoint.",
  Fix: "Three options with amount, cost and resulting health, the simulation result and a transaction preview.",
  Cover:
    "Strike, width, notional and premium, the payout curve and the historical gap distribution with the strike marked.",
  Lender:
    "Debt at risk, shortfall by scenario, positions ranked by distance to liquidation, stale-price borrowing.",
  Replay:
    "A past weekend on a timeline: oracle against shadow, each loan's health at both, what happened at the unfreeze.",
};

/** Mini UI illustration per screen, drawn in brand colours. */
function ScreenArt({ label }: { label: string }) {
  return (
    <div className="relative flex aspect-[364/225] items-center justify-center overflow-hidden rounded-[16px] bg-gradient-to-br from-lilac-2 via-lilac-3 to-white">
      <div className="absolute inset-0 bg-[url('/framer/card-bg.png')] bg-cover bg-bottom opacity-60" />
      <div className="relative w-[72%] rounded-[14px] border border-line bg-white p-3 shadow-float transition-transform duration-500 ease-template group-hover:-translate-y-1 group-hover:scale-[1.02]">
        <div className="mb-2 flex items-center gap-2 text-[12px] font-medium text-ink">
          <span className="grid size-6 place-items-center rounded-[7px] bg-lilac-3 text-primary">
            <MockIcon name={ICON[label] ?? "desk"} className="size-3.5" />
          </span>
          {label}
        </div>
        <div className="flex flex-col gap-1.5">
          {[78, 56, 66, 42].map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="h-1.5 rounded-full bg-off-white" style={{ width: `${w}%` }} />
              <span className="t-num ml-auto h-1.5 w-8 rounded-full bg-lilac-2" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Template "Blog" cards repurposed as the six app screens. */
export function Screens() {
  return (
    <section
      id="screens"
      className="scroll-mt-24 px-5 pb-20 md:px-[30px] md:pb-[100px] lg:pb-[140px]"
    >
      <div className="mx-auto flex max-w-[1280px] flex-col gap-10 md:gap-[60px]">
        <SectionHeader
          tag="The app"
          title="Six screens, one weekend"
          lead="See it, fix it, insure it. The first three carry the demo; the last three prove the numbers."
        />
        <div className="grid gap-x-6 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
          {SCREENS.map((s, i) => (
            <Reveal key={s.href} delay={(i % 3) * 0.1}>
              <Link href={s.href} className="group flex flex-col gap-5">
                <ScreenArt label={s.label} />
                <div className="flex flex-col gap-3">
                  <h3 className="flex items-center gap-2 text-[20px] leading-7 font-medium text-ink">
                    {s.label}
                    <span className="text-muted transition-transform group-hover:translate-x-1">
                      →
                    </span>
                  </h3>
                  <p className="t-body-lg text-pretty">{DETAIL[s.label]}</p>
                </div>
              </Link>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
