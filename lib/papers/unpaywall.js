// Unpaywall: legal open-access copies of a DOI (publisher sites and repositories)
import { getJson, encodePath, CONTACT_EMAIL } from "./util.js";

export async function byDoi(doi) {
  const data = await getJson(`https://api.unpaywall.org/v2/${encodePath(doi)}?email=${CONTACT_EMAIL}`, { ttl: 86400, timeout: 8000 });
  const locations = [data.best_oa_location, ...(data.oa_locations || [])].filter(Boolean);
  return {
    isOpenAccess: !!data.is_oa,
    pdfUrls: [...new Set(locations.map((l) => l.url_for_pdf).filter(Boolean))],
  };
}
