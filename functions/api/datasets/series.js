// Yearly values of an indicator (World Bank or IMF World Economic Outlook) for one country or region
import { json } from "../../../lib/auth.js";
import { parseDatasetId, hasSeries, datasetSeries } from "../../../lib/datasets/index.js";

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const parsed = parseDatasetId(url.searchParams.get("id"));
  const area = (url.searchParams.get("area") || "WLD").toUpperCase();
  if (!hasSeries(parsed) || !/^[A-Z0-9]{2,3}$/.test(area)) return json({ error: "Invalid request." }, 400);
  try {
    return json({ area, points: await datasetSeries(parsed, area) });
  } catch {
    return json({ error: `${parsed.source === "imf" ? "The IMF" : "The World Bank"} didn't respond.` }, 502);
  }
}
