import Image from "next/image";
import Link from "next/link";
import { Reveal } from "@/components/ui/reveal";
import { SectionHeader } from "@/components/ui/section";
import { SCREENS } from "./nav-links";

const DETAIL: Record<(typeof SCREENS)[number]["slug"], string> = {
  markets:
    "Every stock that backs a loan: the frozen oracle beside the live shadow price, the gap, and the loans it pushes toward liquidation.",
  portfolio:
    "Your loans restated at the unfreeze, with the one-signature fix that brings each back to the health you choose.",
  cover:
    "Strike, width and notional priced from ten years of weekend gaps, settled by an onchain program.",
  "called-shot":
    "The price each lending oracle will print at the reopen, hashed and published before it happens.",
  replay:
    "Past weekends hour by hour: oracle against shadow, every loan's health at both, what happened at the unfreeze.",
};

/** A real capture of the screen, framed like the template's blog cards. */
function ScreenArt({ slug, label }: { slug: string; label: string }) {
  return (
    <div className="relative aspect-[364/225] overflow-hidden rounded-[16px] bg-gradient-to-br from-lilac-2 via-lilac-3 to-white">
      <div className="absolute inset-0 bg-[url('/framer/card-bg.png')] bg-cover bg-bottom opacity-60" />
      <div className="absolute inset-x-[7%] top-[9%] bottom-0 overflow-hidden rounded-t-[12px] border border-b-0 border-line bg-white shadow-float transition-transform duration-500 ease-template group-hover:-translate-y-1">
        <Image
          src={`/screens/${slug}.jpg`}
          alt={`${label} screen`}
          width={1160}
          height={717}
          sizes="(min-width: 1024px) 380px, (min-width: 768px) 45vw, 90vw"
          className="h-auto w-full"
        />
      </div>
    </div>
  );
}

/** Template "Blog" cards repurposed as the app's five screens. */
export function Screens() {
  return (
    <section
      id="screens"
      className="scroll-mt-24 px-5 pb-20 md:px-[30px] md:pb-[100px] lg:pb-[140px]"
    >
      <div className="mx-auto flex max-w-[1280px] flex-col gap-10 md:gap-[60px]">
        <SectionHeader
          tag="The app"
          title="Five screens, one weekend"
          lead="See the gap, fix the loan, insure the rest. Then check the numbers."
        />
        <div className="grid gap-x-6 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
          {SCREENS.map((s, i) => (
            <Reveal key={s.href} delay={(i % 3) * 0.1}>
              <Link href={s.href} className="group flex flex-col gap-5">
                <ScreenArt slug={s.slug} label={s.label} />
                <div className="flex flex-col gap-3">
                  <h3 className="flex items-center gap-2 text-[20px] leading-7 font-medium text-ink">
                    {s.label}
                    <span
                      aria-hidden
                      className="text-muted transition-transform group-hover:translate-x-1"
                    >
                      →
                    </span>
                  </h3>
                  <p className="t-body-lg text-pretty">{DETAIL[s.slug]}</p>
                </div>
              </Link>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
