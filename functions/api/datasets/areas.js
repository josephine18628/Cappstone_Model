import { json } from "../../../lib/auth.js";
import { worldbankAreas } from "../../../lib/datasets/index.js";

export async function onRequestGet() {
  try {
    return json({ areas: await worldbankAreas() });
  } catch {
    return json({ areas: [{ id: "WLD", name: "World" }] });
  }
}
