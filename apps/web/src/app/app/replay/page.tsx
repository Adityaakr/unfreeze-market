import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Hero } from "@/components/app/screen";
import { ModeToggle } from "@/components/desk/bits";
import { ReplayView } from "@/components/replay/replay-view";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import {
  assetParam,
  EVENTS,
  eventSummaries,
  getEvent,
  LIVE_DEMO_TAKEN_AT,
  LIVE_ID,
  loadLive,
} from "@/lib/replay/server";

export const metadata: Metadata = { title: "Replay" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ event?: string; asset?: string; mode?: string }>;
}) {
  const sp = await searchParams;
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  const selected = sp.event === LIVE_ID ? LIVE_ID : (getEvent(sp.event ?? "")?.id ?? EVENTS[0]!.id);
  const live = selected === LIVE_ID ? await loadLive(mode, assetParam(sp.asset)) : null;
  return (
    <>
      <Hero
        title="Replay"
        art="replay"
        headline="Prove the numbers on weekends that already happened."
        sub="A past weekend on a timeline: the price the market held against the shadow price, each loan's health at both, and what the unfreeze did. Step through the hours; every chart links to the script that made it."
        aside={
          <ModeToggle mode={mode} takenAt={selected === LIVE_ID ? LIVE_DEMO_TAKEN_AT : null} />
        }
        howHref={null}
      />
      <ReplayView
        events={eventSummaries()}
        event={selected === LIVE_ID ? null : getEvent(selected)}
        live={live}
        selected={selected}
      />
    </>
  );
}
