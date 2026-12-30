import { seed } from "../lib/seeds";
import { presets } from "../lib/topics";
import { Feed } from "../components/feed";

export default async function Page() {
  const initial = await seed(presets[0]);
  return (
    <Feed initial={initial?.cards ?? []} live={!!process.env.LLM_API_KEY} />
  );
}
