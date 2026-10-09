import type { Metadata } from "next";

import StoryCampaign from "@/components/story/StoryCampaign";

export const metadata: Metadata = {
  title: "The Thaw · Space Learning Simulator",
  description: "A story campaign where every chapter is a real physics mission: glacier melt, radio links, sea level and orbital rendezvous.",
};

export default function StoryPage() {
  return <StoryCampaign />;
}
