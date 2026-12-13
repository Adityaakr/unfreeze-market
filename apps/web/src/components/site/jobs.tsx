import { cn } from "@/lib/cn";
import { Reveal } from "@/components/ui/reveal";
import { Section, SectionHeader } from "@/components/ui/section";
import {
  CoverMock,
  FixMock,
  GapMock,
  LenderMock,
  ProjectionMock,
} from "@/components/mocks/feature-mocks";
import { JobIcon } from "./job-icon";

type Job = {
  icon: Parameters<typeof JobIcon>[0]["name"];
  title: string;
  text: string;
  mock: React.ReactNode;
  bg?: "image" | "tint";
  topClass?: string;
};

const JOBS: Job[] = [
  {
    icon: "desk",
    title: "Show the gap",
    text: "The frozen oracle price next to a live shadow price for every collateral asset, the gap in percent, and the time left until pricing resumes.",
    mock: <GapMock />,
    bg: "image",
    topClass: "px-6 pt-8 pb-6 md:px-16",
  },
  {
    icon: "position",
    title: "Project the unfreeze",
    text: "Loan health now and at the shadow price, the liquidation price, and the odds of liquidation by Sunday 20:00 ET and Monday 09:30 ET.",
    mock: <ProjectionMock />,
    bg: "tint",
    topClass: "px-6 pt-14 pb-10 md:px-12",
  },
  {
    icon: "fix",
    title: "Fix it in one signature",
    text: "The repay or top-up that restores your chosen buffer, built and simulated as one transaction for your own wallet to sign.",
    mock: <FixMock />,
    bg: "tint",
    topClass: "px-6 pt-10 pb-10 md:px-10",
  },
  {
    icon: "cover",
    title: "Insure what is left",
    text: "A quote for weekend gap cover priced from real Friday-close to Monday-open moves, settled by an Anchor program on Solana.",
    mock: <CoverMock />,
    bg: "tint",
    topClass: "px-6 pt-10 pb-10 md:px-14",
  },
];

function JobCard({ job, delay, className }: { job: Job; delay: number; className?: string }) {
  return (
    <Reveal
      delay={delay}
      className={cn(
        "flex flex-col overflow-clip rounded-card border border-line",
        job.bg === "tint"
          ? "bg-off-white"
          : "bg-off-white bg-[url('/framer/card-bg.png')] bg-cover bg-bottom",
        className,
      )}
    >
      <div className={cn("flex flex-1 items-center justify-center", job.topClass)}>
        <Reveal scale={0.9} y={0} delay={0.1} className="w-full">
          {job.mock}
        </Reveal>
      </div>
      <div className="flex gap-4 bg-white p-6 md:p-10">
        <JobIcon name={job.icon} />
        <div className="flex flex-col gap-3">
          <h3 className="t-h4">{job.title}</h3>
          <p className="t-body-lg text-pretty">{job.text}</p>
        </div>
      </div>
    </Reveal>
  );
}

/** Template "Feature Section" bento: 55/45 then 45/55 cards, plus a full-width lender card. */
export function Jobs() {
  return (
    <Section id="jobs" flushTop className="scroll-mt-24">
      <div className="flex flex-col gap-[60px]">
        <SectionHeader
          tag="Five jobs, one risk"
          title={<>Everything between Friday&rsquo;s close and the unfreeze</>}
          lead="Unfreeze measures the gap between two prices that already exist, then helps you act on it before the lending market does."
        />
        <div className="flex flex-col gap-6">
          <div className="grid gap-6 lg:grid-cols-[614fr_502fr]">
            <JobCard job={JOBS[0]!} delay={0} />
            <JobCard job={JOBS[1]!} delay={0.1} />
          </div>
          <div className="grid gap-6 lg:grid-cols-[502fr_614fr]">
            <JobCard job={JOBS[2]!} delay={0} />
            <JobCard job={JOBS[3]!} delay={0.1} />
          </div>
          <Reveal className="grid overflow-clip rounded-card border border-line bg-off-white lg:grid-cols-[1fr_1.15fr]">
            <div className="flex flex-col justify-end gap-4 bg-white p-6 md:p-10">
              <JobIcon name="lender" />
              <h3 className="t-h4">Warn lenders and curators</h3>
              <p className="t-body-lg text-pretty">
                Debt at risk at the shadow price, shortfall under −5%, −10% and −20% gaps, positions
                ranked by distance to liquidation, and borrowing drawn at stale prices during the
                freeze.
              </p>
            </div>
            <div className="flex items-center bg-[url('/framer/card-bg.png')] bg-cover bg-center p-6 md:p-10">
              <Reveal scale={0.9} y={0} delay={0.1} className="w-full">
                <LenderMock />
              </Reveal>
            </div>
          </Reveal>
        </div>
      </div>
    </Section>
  );
}
