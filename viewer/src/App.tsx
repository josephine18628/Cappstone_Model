// Kowari file viewer: uploaded PDF and Word files open in the Extend editors, shared live with
// everyone who can see the file, and saved back to Kowari's storage.
import * as React from "react"
import { ArrowLeft, Check, CloudUpload, Loader2, PenLine, Users } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { avatarUrl, connectFile, peersOf, type Live, type Me, type Peer } from "@/lib/live"
import type { PdfLiveState } from "./PdfLive"
import type { DocxLiveState } from "./DocxLive"

// Each editor is large, so only the one a file needs is downloaded
const PdfLive = React.lazy(() => import("./PdfLive").then((m) => ({ default: m.PdfLive })))
const DocxLive = React.lazy(() => import("./DocxLive").then((m) => ({ default: m.DocxLive })))

type FileInfo = { id: string; name: string; kind: "pdf" | "docx"; role: string; ownerName: string; updatedAt: number; updatedBy: string | null; projectId: string | null }
type Saved = { rev: number; by: string; name: string; at: number; client: number }

const fileId = new URLSearchParams(location.search).get("id") || ""
const when = (ms: number) => new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "same-origin", ...init })
  if (res.status === 401) location.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || "Something went wrong.")
  return body as T
}

export default function App() {
  const [info, setInfo] = React.useState<{ file: FileInfo; me: Me } | null>(null)
  const [error, setError] = React.useState("")
  React.useEffect(() => {
    if (!fileId) return setError("No file selected.")
    api<{ file: FileInfo; me: Me }>(`/api/files/${encodeURIComponent(fileId)}/info`)
      .then((data) => {
        setInfo(data)
        document.title = `${data.file.name} | Kowari`
      })
      .catch((err) => setError(err.message))
  }, [])
  if (error) return <Message title="Couldn't open this file" text={error} />
  if (!info) return <Message title="Opening…" />
  return <Workspace file={info.file} me={info.me} />
}

function Workspace({ file, me }: { file: FileInfo; me: Me }) {
  const live = React.useMemo<Live>(() => connectFile(file.id, me), [file.id, me])
  React.useEffect(() => () => {
    live.provider.destroy()
    live.doc.destroy()
  }, [live])

  const [status, setStatus] = React.useState("connecting")
  const [peers, setPeers] = React.useState<Peer[]>([])
  const [revision, setRevision] = React.useState(0)
  const [saved, setSaved] = React.useState<Saved | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [pdfState, setPdfState] = React.useState<PdfLiveState>({ pending: 0 })
  const [docxState, setDocxState] = React.useState<DocxLiveState>({ turn: null, mine: false, dirty: false })
  const pdfRef = React.useRef<{ save: () => Promise<ArrayBuffer> }>(null)
  const docxRef = React.useRef<{ save: () => Promise<ArrayBuffer>; markSaved: () => void; takeTurn: () => void; releaseTurn: () => void }>(null)

  React.useEffect(() => {
    const onStatus = ({ status }: { status: string }) => setStatus(status)
    const onPeers = () => setPeers(peersOf(live))
    const onSaved = () => {
      const s = (live.meta.get("saved") as Saved) || null
      setSaved(s)
      // Everyone loads the new copy, except a Word editor who already has it on screen
      if (s && !(file.kind === "docx" && s.client === live.doc.clientID)) setRevision(s.rev)
    }
    live.provider.on("status", onStatus)
    live.provider.on("sync", (ok: boolean) => ok && (setStatus("synced"), onSaved()))
    live.provider.awareness.on("change", onPeers)
    live.meta.observe(onSaved)
    return () => {
      live.provider.off("status", onStatus)
      live.provider.awareness.off("change", onPeers)
      live.meta.unobserve(onSaved)
    }
  }, [file.kind, live])

  const save = React.useCallback(async () => {
    const source = file.kind === "pdf" ? pdfRef.current : docxRef.current
    if (!source || saving) return
    setSaving(true)
    try {
      const bytes = await source.save()
      await api(`/api/files/${encodeURIComponent(file.id)}`, {
        method: "PUT",
        headers: { "Content-Type": file.kind === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
        body: bytes,
      })
      live.doc.transact(() => {
        // Shared annotations are now part of the saved PDF
        if (file.kind === "pdf") live.doc.getMap("annotations").clear()
        const rev = (((live.meta.get("saved") as Saved) || { rev: 0 }).rev || 0) + 1
        live.meta.set("saved", { rev, by: me.id, name: me.name, at: Date.now(), client: live.doc.clientID })
      })
      docxRef.current?.markSaved()
    } catch (err) {
      alertError(err)
    } finally {
      setSaving(false)
    }
  }, [file.id, file.kind, live, me, saving])

  // Word: save automatically after a short pause in editing
  React.useEffect(() => {
    if (file.kind !== "docx" || !docxState.mine || !docxState.dirty) return
    const timer = window.setTimeout(save, 20000)
    return () => window.clearTimeout(timer)
  }, [docxState, file.kind, save])

  // Don't lose unsaved Word edits by closing the tab
  React.useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (docxState.dirty) e.preventDefault()
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [docxState.dirty])

  const lastSaved = saved ? `Saved by ${saved.by === me.id ? "you" : saved.name}, ${when(saved.at)}` : file.updatedBy ? `Saved by ${file.updatedBy}, ${when(file.updatedAt)}` : `Uploaded by ${file.ownerName}`

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex min-h-14 flex-wrap items-center gap-3 border-b px-3 py-2">
        <a href="/documents" aria-label="Back to documents" className={buttonVariants({ variant: "ghost", size: "icon" })}>
          <ArrowLeft className="size-4" />
        </a>
        <span
          className="flex size-8 shrink-0 items-center"
          dangerouslySetInnerHTML={{ __html: (window as unknown as { KowariFileIcon?: (k: string, s: number) => string }).KowariFileIcon?.(file.kind, 30) ?? "" }}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{file.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {status === "disconnected" ? "Offline: reconnecting…" : lastSaved}
          </p>
        </div>
        <Presence peers={peers} me={me} turn={docxState.turn} />
        {file.kind === "pdf" ? (
          <Button onClick={save} disabled={saving || pdfState.pending === 0} title="Write the shared annotations into the PDF">
            {saving ? <Loader2 className="size-4 animate-spin" /> : pdfState.pending ? <CloudUpload className="size-4" /> : <Check className="size-4" />}
            {pdfState.pending ? `Save ${pdfState.pending} change${pdfState.pending === 1 ? "" : "s"}` : "Saved"}
          </Button>
        ) : null}
        {file.kind === "docx" && !docxState.mine && (
          <Button variant="outline" onClick={() => coEdit(file)} title="Turn this Word file into a Kowari document that several people can type in at once">
            <Users className="size-4" />Co-edit live
          </Button>
        )}
        {file.kind === "pdf" ? null : docxState.mine ? (
          <>
            <span className="text-xs text-muted-foreground">{saving ? "Saving…" : docxState.dirty ? "Unsaved changes" : "All changes saved"}</span>
            <Button variant="outline" onClick={async () => { if (docxState.dirty) await save(); docxRef.current?.releaseTurn() }}>
              Done editing
            </Button>
            <Button onClick={save} disabled={saving || !docxState.dirty}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <CloudUpload className="size-4" />}Save
            </Button>
          </>
        ) : docxState.turn ? (
          <span className="rounded-full bg-muted px-3 py-1.5 text-xs">
            <PenLine className="mr-1 inline size-3.5" />
            {docxState.turn.name} is editing. You'll see each save here.
          </span>
        ) : (
          <Button onClick={() => docxRef.current?.takeTurn()}>
            <PenLine className="size-4" />Edit
          </Button>
        )}
      </header>
      <main className="min-h-0 flex-1">
        <React.Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading the editor…</p>}>
        {file.kind === "pdf" ? (
          <PdfLive ref={pdfRef} fileId={file.id} fileName={file.name} revision={revision} live={live} me={me} onState={setPdfState} />
        ) : (
          <DocxLive ref={docxRef} fileId={file.id} fileName={file.name} revision={revision} live={live} me={me} peers={peers} onState={setDocxState} />
        )}
        </React.Suspense>
      </main>
    </div>
  )
}

function Presence({ peers, me, turn }: { peers: Peer[]; me: Me; turn: { id: string } | null }) {
  const seen = new Set<string>([me.id])
  const others = peers.filter((p) => !seen.has(p.id) && seen.add(p.id))
  if (!others.length) return null
  return (
    <div className="flex items-center" title={`${others.map((p) => p.name).join(", ")} ${others.length === 1 ? "is" : "are"} here`}>
      <Users className="mr-2 size-4 text-muted-foreground" />
      {others.slice(0, 5).map((p) => (
        <img
          key={p.id}
          src={avatarUrl(p.avatar, p.name)}
          alt={p.name}
          className="-ml-1.5 size-7 rounded-full bg-muted first:ml-0"
          style={{ boxShadow: `0 0 0 2px var(--background), 0 0 0 ${turn?.id === p.id ? 4 : 3}px ${p.color}` }}
        />
      ))}
      {others.length > 5 && <span className="-ml-1.5 grid size-7 place-items-center rounded-full bg-muted text-xs">+{others.length - 5}</span>}
    </div>
  )
}

// Make a Kowari document from the Word file (same project when you own it) and import it there
async function coEdit(file: FileInfo) {
  const title = file.name.replace(/\.docx$/i, "")
  const create = (projectId: string | null) =>
    api<{ document: { id: string } }>("/api/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, template: "blank", projectId }),
    })
  try {
    const { document } = await create(file.role === "owner" ? file.projectId : null).catch(() => create(null))
    location.href = `/doc?id=${encodeURIComponent(document.id)}&import=${encodeURIComponent(file.id)}`
  } catch (err) {
    alertError(err)
  }
}

function Message({ title, text }: { title: string; text?: string }) {
  return (
    <div className="grid h-dvh place-items-center p-6 text-center">
      <div>
        <p className="font-medium">{title}</p>
        {text && <p className="mt-1 text-sm text-muted-foreground">{text}</p>}
        <a className="mt-4 inline-block text-sm underline" href="/documents">Back to documents</a>
      </div>
    </div>
  )
}

function alertError(err: unknown) {
  const message = err instanceof Error ? err.message : "Couldn't save the file."
  window.dispatchEvent(new CustomEvent("kowari-toast", { detail: message }))
  console.error(message)
}
