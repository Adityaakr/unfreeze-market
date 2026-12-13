import { NextResponse } from "next/server";
import { eventSummaries, LIVE_ID } from "@/lib/replay/server";

/** GET /api/replay: the replayable weekends (past events from research/, plus this weekend live). */
export function GET() {
  return NextResponse.json({
    events: eventSummaries(),
    live: {
      id: LIVE_ID,
      path: "/api/replay/live?asset=NVDA",
      about: "this weekend from the recorder",
    },
    scripts: ["research/scripts/replay.ts", "research/scripts/kamino-loans.ts"],
  });
}
