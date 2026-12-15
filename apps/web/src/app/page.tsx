import { SiteHeader } from "@/components/site/header";
import { Hero } from "@/components/site/hero";
import { SourcesBand } from "@/components/site/sources-band";
import { Jobs } from "@/components/site/jobs";
import { Steps } from "@/components/site/steps";
import { Evidence } from "@/components/site/evidence";
import { FixOptions } from "@/components/site/fix-options";
import { DataSources } from "@/components/site/data-sources";
import { November } from "@/components/site/november";
import { MarketBusiness } from "@/components/site/market";
import { Faq } from "@/components/site/faq";
import { Screens } from "@/components/site/screens";
import { Cta } from "@/components/site/cta";
import { SiteFooter } from "@/components/site/footer";

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main>
        <Hero />
        <SourcesBand />
        <Jobs />
        <Steps />
        <Evidence />
        <FixOptions />
        <DataSources />
        <November />
        <MarketBusiness />
        <Faq />
        <Screens />
        <Cta />
      </main>
      <SiteFooter />
    </>
  );
}
