import { Button } from "@/components/ui/button";
import { FreezeStatus } from "@/components/ui/freeze-status";
import { Reveal } from "@/components/ui/reveal";
import { RiskBadge } from "@/components/risk/risk-badge";
import { MockIcon, SampleLabel } from "@/components/mocks/mock-chrome";

/** Template CTA block: rounded card over the stripe gradient, copy left, floating product cards right. */
export function Cta() {
  return (
    <section className="bg-off-white px-5 pt-16 md:px-[30px] md:pt-20">
      <div className="relative mx-auto grid max-w-[1280px] overflow-hidden rounded-[24px] border border-line bg-white lg:grid-cols-2">
        <div className="pointer-events-none absolute inset-0 bg-[url('/framer/cta-bg.png')] bg-cover bg-right opacity-90" />
        <div className="pointer-events-none absolute inset-y-0 left-0 w-full bg-gradient-to-r from-white via-white/90 to-transparent lg:w-[60%]" />
        <Reveal className="relative flex flex-col items-start gap-6 p-6 py-12 md:p-12 lg:p-[70px] lg:pr-6">
          <FreezeStatus />
          <h2 className="t-h2 text-balance">Check your loan before Sunday 21:00 ET</h2>
          <p className="t-body max-w-[520px] text-pretty">
            Paste a wallet or open the desk. If the projection says act, the fix is one simulated
            transaction away. If it says wait, you will know why.
          </p>
          <div className="flex w-full flex-col gap-4 sm:w-auto sm:flex-row">
            <Button href="/app/desk" size="lg">
              Launch the desk
            </Button>
            <Button href="/#faq" variant="ghost" size="lg">
              Read the FAQ
            </Button>
          </div>
        </Reveal>
        <div className="relative hidden min-h-[460px] items-center justify-center p-10 md:flex">
          <Reveal scale={0.9} y={0} delay={0.1} className="relative h-[430px] w-[480px]">
            <div className="absolute top-0 right-0 w-[290px] rounded-[22px] bg-ink p-5 text-white shadow-float">
              <div className="flex items-center justify-between">
                <span className="text-[18px] font-bold">NVDAx loan</span>
                <span className="t-num text-[12px] text-white/60">Kamino</span>
              </div>
              <div className="mt-6 text-[13px] text-lilac">Health at shadow</div>
              <div className="flex items-end justify-between">
                <span className="t-num text-[34px] leading-10">1.12</span>
                <RiskBadge level="watch" />
              </div>
            </div>
            <div className="absolute top-[150px] left-0 w-[250px] rounded-[16px] border border-line bg-white p-4 shadow-float">
              <div className="flex items-center justify-between text-[13px] text-muted">
                <span className="flex items-center gap-1.5">
                  <MockIcon name="fix" className="size-4" /> Cheapest fix
                </span>
                <SampleLabel />
              </div>
              <div className="t-num mt-3 text-[15px] text-ink">Repay 1,840 USDC</div>
              <div className="mt-3 h-1.5 rounded-full bg-off-white">
                <div className="h-full w-[62%] rounded-full bg-primary" />
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-line-2 pt-3">
                <span className="text-[13px] text-body">Health after</span>
                <span className="t-num text-[13px] text-ink">1.25</span>
              </div>
            </div>
            <div className="absolute right-6 bottom-0 w-[300px] rounded-[16px] border border-line bg-white p-4 shadow-float">
              <div className="text-[13px] text-muted">Act when expected loss &gt; cost of fix</div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-[10px] bg-off-white p-2.5">
                  <div className="text-[11px] text-muted">Expected loss</div>
                  <div className="t-num text-[16px] text-ink">$214.70</div>
                </div>
                <div className="rounded-[10px] bg-off-white p-2.5">
                  <div className="text-[11px] text-muted">Cheapest fix</div>
                  <div className="t-num text-[16px] text-ink">$0.01</div>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
