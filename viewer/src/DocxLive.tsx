// Extend Word editor with edit turns: the Word engine can't merge two people's typing, so one person
// edits at a time and everyone else follows along, seeing each save as it happens.
import * as React from "react"
import { DocxEditorPreview } from "@/components/extend/docx-editor"
import type { Live, Me, Peer } from "@/lib/live"

type Turn = { id: string; name: string; since: number }
type Controller = { model: unknown; documentLoadNonce: number; isImporting: boolean; getDocxBytes: () => Promise<ArrayBuffer> }

export type DocxLiveState = { turn: Turn | null; mine: boolean; dirty: boolean }

export const DocxLive = React.forwardRef<{ save: () => Promise<ArrayBuffer>; markSaved: () => void; takeTurn: () => void; releaseTurn: () => void }, {
  fileId: string
  fileName: string
  revision: number
  live: Live
  me: Me
  peers: Peer[]
  onState: (state: DocxLiveState) => void
}>(function DocxLive({ fileId, fileName, revision, live, me, peers, onState }, ref) {
  const [turn, setTurn] = React.useState<Turn | null>(() => (live.meta.get("turn") as Turn) || null)
  const controller = React.useRef<Controller | null>(null)
  // Unsaved = the document model differs from the one last loaded or saved
  const baseline = React.useRef<{ model: unknown; nonce: number } | null>(null)
  const [dirty, setDirty] = React.useState(false)

  React.useEffect(() => {
    const update = () => setTurn((live.meta.get("turn") as Turn) || null)
    live.meta.observe(update)
    return () => live.meta.unobserve(update)
  }, [live])

  // A turn only counts while its holder still has the file open
  const holderHere = turn ? turn.id === me.id || peers.some((p) => p.id === turn.id) : false
  const activeTurn = holderHere ? turn : null
  const mine = activeTurn?.id === me.id

  React.useEffect(() => onState({ turn: activeTurn, mine, dirty }), [activeTurn, mine, dirty, onState])

  React.useImperativeHandle(ref, () => ({
    save: () => controller.current!.getDocxBytes(),
    markSaved: () => {
      const c = controller.current
      if (c) baseline.current = { model: c.model, nonce: c.documentLoadNonce }
      setDirty(false)
    },
    takeTurn: () => live.meta.set("turn", { id: me.id, name: me.name, since: Date.now() }),
    releaseTurn: () => {
      if ((live.meta.get("turn") as Turn | undefined)?.id === me.id) live.meta.delete("turn")
    },
  }))

  const onEditor = React.useCallback((editor: Controller) => {
    controller.current = editor
    if (editor.isImporting) return
    // A newly imported file (first load, or someone's save) is the new baseline
    if (!baseline.current || baseline.current.nonce !== editor.documentLoadNonce) {
      baseline.current = { model: editor.model, nonce: editor.documentLoadNonce }
    }
    const isDirty = editor.model !== baseline.current.model
    setDirty((d) => (d === isDirty ? d : isDirty))
  }, [])

  return (
    <DocxEditorPreview
      className="h-full"
      src={`/api/files/${encodeURIComponent(fileId)}?download=1&v=${revision}`}
      fileName={fileName}
      isDark={false}
      onIsDarkChange={() => {}}
      readOnly={!mine}
      onEditor={onEditor}
    />
  )
})
