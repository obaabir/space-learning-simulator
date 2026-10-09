import type { Metadata } from "next";

import LaunchSite from "@/components/launchsite/LaunchSite";

export const metadata: Metadata = {
  title: "Corvane Gulf Launch Complex · Space Learning Simulator",
  description: "Fly from orbit down to a fictional rocket company's launch site on the Texas Gulf coast.",
};

/** `?view=site` opens directly at the launch site; `&focus=<id>` picks an object. */
export default async function LaunchSitePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { view, focus } = await searchParams;
  return (
    <LaunchSite initialView={view === "site" ? "site" : "earth"} initialFocus={typeof focus === "string" ? focus : null} />
  );
}
