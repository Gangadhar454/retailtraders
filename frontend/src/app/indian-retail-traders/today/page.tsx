import { redirect } from "next/navigation";

import { fetchReportsOverview } from "@/lib/reportsApi";

export const revalidate = 60;

export default async function TodayReportRedirectPage() {
  const overview = await fetchReportsOverview();
  if (overview?.latest_day) {
    redirect(`/indian-retail-traders/daily/${overview.latest_day}`);
  }
  redirect("/indian-retail-traders");
}
