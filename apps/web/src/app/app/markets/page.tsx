import { redirect } from "next/navigation";

/** Markets and the Desk were one view of the same assets; they are merged at /app/desk. */
export default function Page() {
  redirect("/app/desk");
}
