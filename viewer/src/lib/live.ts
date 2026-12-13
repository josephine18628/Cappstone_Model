// Live sync for uploaded files: one Yjs document per file, carried by Kowari's collaboration
// Durable Object through /api/files/:id/live (the server checks access and names each person).
import * as Y from "yjs"
import YProvider from "y-partyserver/provider"

export type Avatar = { style: string; seed: string }
export type Me = { id: string; name: string; avatar?: Avatar }
export type Peer = Me & { clientId: number; color: string; editing?: boolean }

const COLORS = ["#4928fd", "#e5484d", "#18b170", "#d99a06", "#2a6fb8", "#ba81ee", "#f4889a", "#0f7d4f"]
export const colorFor = (id: string) => COLORS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length]
export const avatarUrl = (a?: Avatar, name = "") =>
  `https://api.dicebear.com/9.x/${encodeURIComponent(a?.style || "open-peeps")}/svg?seed=${encodeURIComponent(a?.seed || name)}`

export function connectFile(fileId: string, me: Me) {
  const doc = new Y.Doc()
  const provider = new YProvider(location.host, `file-${fileId}`, doc, {
    prefix: `/api/files/${encodeURIComponent(fileId)}/live`,
  })
  provider.awareness.setLocalStateField("user", { ...me, color: colorFor(me.id) })
  return { doc, provider, meta: doc.getMap<unknown>("meta") }
}
export type Live = ReturnType<typeof connectFile>

export function peersOf(live: Live): Peer[] {
  const list: Peer[] = []
  live.provider.awareness.getStates().forEach((state, clientId) => {
    if (clientId !== live.provider.awareness.clientID && state.user) list.push({ clientId, ...(state.user as Me), color: (state.user as Peer).color })
  })
  return list
}

// Annotations hold Dates, image data and byte arrays; keep them intact through JSON
function toBase64(bytes: Uint8Array) {
  let s = ""
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromBase64 = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0))

export function encodeValue(value: unknown): string {
  return JSON.stringify(value, function (this: Record<string, unknown>, key, v) {
    const raw = this[key]
    if (raw instanceof Date) return { $date: raw.getTime() }
    if (typeof ImageData !== "undefined" && raw instanceof ImageData) return { $image: { w: raw.width, h: raw.height, d: toBase64(new Uint8Array(raw.data.buffer)) } }
    if (raw instanceof ArrayBuffer) return { $bytes: toBase64(new Uint8Array(raw)) }
    if (ArrayBuffer.isView(raw)) return { $bytes: toBase64(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)) }
    return v
  })
}

export function decodeValue<T>(text: string): T {
  return JSON.parse(text, (_key, v) => {
    if (v && typeof v === "object") {
      if ("$date" in v) return new Date(v.$date)
      if ("$image" in v) return new ImageData(new Uint8ClampedArray(fromBase64(v.$image.d).buffer), v.$image.w, v.$image.h)
      if ("$bytes" in v) return fromBase64(v.$bytes)
    }
    return v
  })
}
