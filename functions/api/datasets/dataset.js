import { json } from "../../../lib/auth.js";
import { parseDatasetId, resolveDataset } from "../../../lib/datasets/index.js";
import { sheetFiles } from "./file.js";

export async function onRequestGet({ request, env, data }) {
  const parsed = parseDatasetId(new URL(request.url).searchParams.get("id"));
  if (!parsed) return json({ error: "Unknown dataset id." }, 400);
  let dataset;
  try {
    dataset = await resolveDataset(parsed, env);
  } catch (err) {
    return json({ error: err.status === 429 ? "The source is busy right now. Try again in a minute." : "The source didn't respond." }, 502);
  }
  if (!dataset) return json({ error: "We couldn't find this dataset." }, 404);

  const saved = await env.DB.prepare("SELECT 1 FROM bookmarks WHERE user_id = ? AND paper_id = ?").bind(data.user.id, dataset.id).first();
  // CSV and Excel files that open in the spreadsheet editor
  return json({ dataset, saved: !!saved, sheetFiles: sheetFiles(dataset) });
}
