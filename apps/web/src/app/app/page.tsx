import { checkpoints } from "@unfreeze/engine";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * While the oracles are frozen the Desk is the live view. When markets are open every gap reads
 * about zero, so the app opens on the recorded reopen (the called shot) with a countdown to the
 * next freeze instead.
 */
export default function AppIndex() {
  const { phase } = checkpoints(Math.floor(Date.now() / 1000));
  redirect(phase === "open" ? "/app/called-shot" : "/app/desk");
}
