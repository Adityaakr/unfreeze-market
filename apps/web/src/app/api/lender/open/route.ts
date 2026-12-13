import { NextResponse, type NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
/** Jupiter Lend vaults program (@jup-ag/lend-read VAULTS_PROGRAM). */
const JUP_VAULTS_PROGRAM = "jupr81YtYssSyPt8jbnGuiWon5f6x9TcDEFxYe3Bdzi";

/**
 * GET /api/lender/open?loan=&owner=: opens a ranked loan in the Position screen. Kamino loans carry
 * their owner. A Jupiter Lend loan (jup:<vault>:<nft>) is a position NFT: its holder is read from
 * chain (one getProgramAccounts read, no signing) and the browser is sent to /app/position?wallet=<holder>.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const loan = sp.get("loan") ?? "";
  const owner = sp.get("owner") ?? "";
  const to = (wallet: string) =>
    NextResponse.redirect(
      new URL(`/app/position?wallet=${wallet}#loan-${encodeURIComponent(loan)}`, req.nextUrl),
      303,
    );
  if (ADDR.test(owner)) return to(owner);
  const jup = /^jup:(\d{1,6}):(\d{1,9})$/.exec(loan);
  if (jup) {
    try {
      const [{ PublicKey }, { resolveNftOwner }] = await Promise.all([
        import("@solana/web3.js"),
        import("@unfreeze/lending"),
      ]);
      const vault = Buffer.alloc(2);
      vault.writeUInt16LE(Number(jup[1]));
      const id = Buffer.alloc(4);
      id.writeUInt32LE(Number(jup[2]));
      // Position NFT mint: PDA ["position_mint", vault_id u16 LE, position_id u32 LE] of the vaults program.
      const [mint] = PublicKey.findProgramAddressSync(
        [Buffer.from("position_mint"), vault, id],
        new PublicKey(JUP_VAULTS_PROGRAM),
      );
      const holder = await resolveNftOwner(mint.toBase58());
      if (holder && ADDR.test(holder)) return to(holder);
      return NextResponse.json(
        {
          error: "Could not resolve the holder of this Jupiter Lend position.",
          mint: mint.toBase58(),
        },
        { status: 404 },
      );
    } catch (e) {
      return NextResponse.json(
        { error: `Jupiter Lend read failed: ${e instanceof Error ? e.message : String(e)}` },
        { status: 502 },
      );
    }
  }
  return NextResponse.json(
    { error: "Pass owner=<wallet> (Kamino) or loan=jup:<vault>:<position> (Jupiter Lend)." },
    { status: 400 },
  );
}
