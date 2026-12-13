import { NextResponse } from "next/server";

/** GET /api: the route index, for agents and people exploring the API. Static; no reads. */
export function GET() {
  return NextResponse.json({
    name: "Unfreeze API",
    about: "Weekend risk desk for stock-backed loans on Solana. No key needed; none is returned.",
    openapi: "/openapi.json",
    docs: "https://github.com/Adityaakr/unfreeze-market/blob/main/docs/api.md",
    llms: ["/llms.txt", "/llms-full.txt"],
    modes:
      "Add ?mode=demo for the recorded mid-freeze snapshot of Sat 12 Dec 2026; live is the default.",
    routes: [
      {
        method: "GET",
        path: "/api/desk",
        returns: "shadow price vs frozen oracle for every collateral asset",
      },
      {
        method: "GET",
        path: "/api/desk/{asset}",
        returns: "every source behind one asset's shadow price",
      },
      {
        method: "GET",
        path: "/api/position?wallet=",
        returns: "a wallet's stock-backed loans projected to T1 and T2",
      },
      {
        method: "GET",
        path: "/api/fix?wallet=&loan=&target=",
        returns: "three fixes sized to the target health",
      },
      {
        method: "POST",
        path: "/api/fix/build",
        returns: "one fix as an unsigned, simulated mainnet transaction",
      },
      { method: "GET", path: "/api/fix/confirm?sig=", returns: "mainnet signature status" },
      {
        method: "GET",
        path: "/api/cover?stock=&strike=&width=&notional=",
        returns: "weekend gap cover price and devnet pool state",
      },
      { method: "GET", path: "/api/cover/policies?buyer=", returns: "a devnet wallet's policies" },
      {
        method: "POST",
        path: "/api/cover/quote",
        returns: "signed quote and unsigned devnet buy_cover transaction",
      },
      {
        method: "POST",
        path: "/api/cover/submit",
        returns: "relays a signed gap-cover transaction to devnet",
      },
      { method: "POST", path: "/api/cover/faucet", returns: "demo USDC and devnet SOL (no value)" },
      {
        method: "GET",
        path: "/api/lender?market=",
        returns:
          "one lending market restated at shadow prices: debt at risk, scenarios, ranked loans",
      },
      {
        method: "GET",
        path: "/api/lender/report?market=&format=json|csv",
        returns: "the weekend report with every ranked loan",
      },
      {
        method: "POST",
        path: "/api/lender/webhook",
        returns: "posts the weekend report to a public https endpoint",
      },
      {
        method: "GET",
        path: "/api/lender/open?loan=",
        returns: "redirects a ranked loan to Position",
      },
      { method: "GET", path: "/api/replay", returns: "replayable weekends and their scripts" },
      {
        method: "GET",
        path: "/api/replay/{id}",
        returns: "a past weekend's timeline and loans, or id=live for this weekend",
      },
      { method: "GET", path: "/api/alerts?wallet=", returns: "alert rules and inbox of a wallet" },
      {
        method: "POST",
        path: "/api/alerts",
        returns: "creates an alert rule; answers its manage token",
      },
      { method: "DELETE", path: "/api/alerts/{id}", returns: "removes a rule (x-manage-token)" },
      {
        method: "POST",
        path: "/api/alerts/{id}/test",
        returns: "sends a test alert (x-manage-token)",
      },
      {
        method: "GET",
        path: "/api/actions/fix?wallet=&loan=&target=",
        returns: "Solana Action (Blink) card for a loan's fix",
      },
      {
        method: "POST",
        path: "/api/actions/fix?kind=",
        returns: "the fix as an unsigned, simulated transaction for the loan owner",
      },
      { method: "GET", path: "/actions.json", returns: "Solana Actions rules for /app/fix links" },
      {
        method: "GET",
        path: "/api/cg/asset/{symbol}",
        returns: "CoinGecko bundle for one wrapper token",
      },
      {
        method: "GET",
        path: "/api/cg/market",
        returns: "CoinGecko market context and collateral rows",
      },
      { method: "GET", path: "/api/cg/logos", returns: "token and protocol logo URLs" },
      {
        method: "GET",
        path: "/api/cg/stream?assets=",
        returns: "server-sent live trades and prices",
      },
      {
        method: "GET",
        path: "/api/cg/usage",
        returns: "every CoinGecko endpoint used, its purpose and call counts",
      },
    ],
    recorder: "https://recorder-production-0e34e716.up.railway.app",
    attribution:
      "Data by CoinGecko API. Shadow prices, grades and advice are Unfreeze computations.",
    disclaimer: "Measures risk, not financial advice.",
  });
}
