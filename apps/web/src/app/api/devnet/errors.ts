import { NextResponse } from "next/server";
import { DevnetError } from "@/lib/devnet/server";

export function fail(e: unknown) {
  if (e instanceof DevnetError)
    return NextResponse.json({ error: e.message }, { status: e.status });
  return NextResponse.json(
    { error: e instanceof Error ? e.message.slice(0, 300) : String(e) },
    { status: 502 },
  );
}
