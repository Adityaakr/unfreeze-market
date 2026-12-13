/**
 * Solana Actions spec (v2.4) types and headers, hand-written so the web app needs no extra
 * dependency. https://solana.com/docs/advanced/actions
 */
export const ACTION_VERSION = "2.4";
/** Solana mainnet (CAIP-2). Fix transactions are mainnet; the server never signs them. */
export const MAINNET_CAIP2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

export const ACTIONS_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": ACTION_VERSION,
  "X-Blockchain-Ids": MAINNET_CAIP2,
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

export interface LinkedAction {
  type: "transaction" | "post" | "external-link";
  href: string;
  label: string;
  parameters?: { type?: "text" | "number" | "select"; name: string; label?: string; required?: boolean; options?: { label: string; value: string; selected?: boolean }[] }[];
}

export interface ActionGetResponse {
  type: "action" | "completed";
  icon: string;
  title: string;
  description: string;
  label: string;
  disabled?: boolean;
  links?: { actions: LinkedAction[] };
  error?: { message: string };
}

export interface ActionPostResponse {
  type: "transaction";
  transaction: string;
  message?: string;
  links?: { next: { type: "inline"; action: ActionGetResponse } };
}

export const isPubkey = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

export function actionJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: ACTIONS_CORS_HEADERS });
}

export function actionError(message: string, status = 400): Response {
  return actionJson({ message }, status);
}

/** dial.to renders any Action URL as a signable Blink. */
export function blinkUrl(actionUrl: string): string {
  return `https://dial.to/?action=${encodeURIComponent(`solana-action:${actionUrl}`)}&cluster=mainnet`;
}
