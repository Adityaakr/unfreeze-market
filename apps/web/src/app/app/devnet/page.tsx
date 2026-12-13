import { redirect } from "next/navigation";

/** The separate devnet area became Portfolio: one app, one place for your loans. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ wallet?: string }>;
}) {
  const w = (await searchParams).wallet;
  redirect(w ? `/app/portfolio?wallet=${w}` : "/app/portfolio");
}
