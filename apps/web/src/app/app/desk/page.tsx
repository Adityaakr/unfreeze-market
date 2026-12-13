import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ModeToggle } from "@/components/desk/bits";
import { DeskView } from "@/components/desk/desk-view";
import { DEMO_TAKEN_AT } from "@/lib/desk/demo";
import { loadDesk } from "@/lib/desk/load";
import { loadDeskMarket } from "@/lib/desk/market";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";

export const metadata: Metadata = { title: "Markets" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const sp = await searchParams;
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  const [data, market] = await Promise.all([loadDesk(mode), loadDeskMarket()]);
  return (
    <DeskView
      initial={data}
      market={market}
      snapshot={<ModeToggle mode={data.mode} takenAt={DEMO_TAKEN_AT} />}
    />
  );
}
