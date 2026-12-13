import { redirect } from "next/navigation";

/** Moved to /app/portfolio/fix. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ wallet?: string; loan?: string }>;
}) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  if (sp.wallet) q.set("wallet", sp.wallet);
  if (sp.loan) q.set("loan", sp.loan);
  redirect(`/app/portfolio/fix${q.size ? `?${q}` : ""}`);
}
