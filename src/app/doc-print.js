// PDF export: render the document to print HTML and lay it out in pages with Paged.js, then print to PDF.
import { readState, renderPrintHtml } from "/app/editor/main.js?v=f239a91r0ue";
import { Previewer } from "https://cdn.jsdelivr.net/npm/pagedjs@0.4.3/dist/paged.esm.js";

const id = new URLSearchParams(location.search).get("id") || "";
const status = document.querySelector(".pb-status");
const printBtn = document.querySelector("[data-print]");
document.querySelector("[data-back]").href = `/doc?id=${encodeURIComponent(id)}`;

async function run() {
  if (!id) throw new Error("No document selected.");
  const [infoRes, stateRes] = await Promise.all([
    fetch(`/api/documents/${encodeURIComponent(id)}`, { credentials: "same-origin" }),
    fetch(`/api/documents/${encodeURIComponent(id)}/state`, { credentials: "same-origin" }),
  ]);
  if (infoRes.status === 401) return location.replace("/login");
  if (!infoRes.ok || !stateRes.ok) throw new Error("Couldn't load this document.");
  const { document: doc } = await infoRes.json();
  document.title = `${doc.title} | PDF`;
  const state = readState(new Uint8Array(await stateRes.arrayBuffer()));

  const content = document.createElement("div");
  content.className = "print-doc" + (state.meta.style === "ashesi" || doc.template === "ashesi" ? " ashesi" : " plain");
  content.innerHTML = renderPrintHtml(state);

  status.textContent = "Laying out pages…";
  const previewer = new Previewer();
  const fragment = document.createElement("template");
  fragment.innerHTML = content.outerHTML;
  const flow = await previewer.preview(fragment.content, ["/app/print.css?v=f239a91r0ue"], document.querySelector("#pages"));
  status.textContent = `${flow.total} page${flow.total === 1 ? "" : "s"} ready. Choose “Save as PDF” in the print window.`;
  printBtn.disabled = false;
}

printBtn.addEventListener("click", () => window.print());
run().catch((err) => { status.textContent = err.message; });
