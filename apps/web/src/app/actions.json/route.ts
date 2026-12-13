import { ACTIONS_CORS_HEADERS } from "@/lib/actions/blink";

/**
 * /actions.json at the domain root (Solana Actions spec): Blink clients that meet a link to the
 * Fix screen fetch the Action behind it instead. Query strings carry over.
 */
export function GET() {
  return Response.json(
    {
      rules: [
        { pathPattern: "/app/fix", apiPath: "/api/actions/fix" },
        { pathPattern: "/api/actions/**", apiPath: "/api/actions/**" },
      ],
    },
    { headers: ACTIONS_CORS_HEADERS },
  );
}

export const OPTIONS = () => new Response(null, { headers: ACTIONS_CORS_HEADERS });
