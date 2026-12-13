// Yearly values of a World Bank indicator for one country or region
import { json } from "../../../lib/auth.js";
import { parseDatasetId, worldbankSeries } from "../../../lib/datasets/index.js";

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const parsed = parseDatasetId(url.searchParams.get("id"));
  const area = (url.searchParams.get("area") || "WLD").toUpperCase();
  if (!parsed || parsed.source !== "worldbank" || !/^[A-Z0-9]{2,3}$/.test(area)) return json({ error: "Invalid request." }, 400);
  try {
    return json({ area, points: await worldbankSeries(parsed.key, area) });
  } catch {
    return json({ error: "The World Bank didn't respond." }, 502);
  }
}
