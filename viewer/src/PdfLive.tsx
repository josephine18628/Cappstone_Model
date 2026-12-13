// Extend PDF editor with live shared annotations: every highlight, comment, drawing, stamp and
// signature is mirrored into the file's shared map, and other people's changes are applied as they happen.
import * as React from "react"
import type { AnnotationEvent } from "@embedpdf/plugin-annotation"
import type { PdfAnnotationObject } from "@embedpdf/models"
import { PDFEditor, type PDFEditorHandle } from "@/components/extend/pdf-editor"
import { decodeValue, encodeValue, type Live, type Me } from "@/lib/live"

type Entry = { p: number; j: string; by: string; name: string; at: number }

export type PdfLiveState = { pending: number; lastBy?: string }

export const PdfLive = React.forwardRef<{ save: () => Promise<ArrayBuffer> }, {
  fileId: string
  fileName: string
  revision: number
  live: Live
  me: Me
  onState: (state: PdfLiveState) => void
}>(function PdfLive({ fileId, fileName, revision, live, me, onState }, ref) {
  const editor = React.useRef<PDFEditorHandle>(null)
  const annotations = React.useMemo(() => live.doc.getMap<Entry>("annotations"), [live])
  const known = React.useRef(new Set<string>()) // annotation ids currently in the viewer
  const echo = React.useRef(new Map<string, number>()) // ids just applied from someone else
  const loaded = React.useRef(false)

  React.useImperativeHandle(ref, () => ({
    save: () => editor.current!.getDocumentBuffer(),
  }))

  const report = React.useCallback(() => {
    let lastBy: string | undefined
    let lastAt = 0
    annotations.forEach((e) => {
      if (e.at > lastAt) [lastAt, lastBy] = [e.at, e.name]
    })
    onState({ pending: annotations.size, lastBy })
  }, [annotations, onState])

  const applyRemote = React.useCallback((id: string, entry: Entry | undefined, oldEntry?: Entry) => {
    const handle = editor.current
    if (!handle || !loaded.current) return
    echo.current.set(id, Date.now() + 1500)
    if (!entry) {
      if (!known.current.has(id)) return
      handle.applyRemoteAnnotation({ type: "delete", pageIndex: oldEntry?.p ?? 0, id })
      known.current.delete(id)
      return
    }
    const annotation = decodeValue<PdfAnnotationObject>(entry.j)
    handle.applyRemoteAnnotation({ type: "upsert", pageIndex: entry.p, annotation, exists: known.current.has(id) })
    known.current.add(id)
  }, [])

  // Other people's changes
  React.useEffect(() => {
    const observer = (event: import("yjs").YMapEvent<Entry>, tr: import("yjs").Transaction) => {
      if (!tr.local) event.changes.keys.forEach((change, id) => applyRemote(id, annotations.get(id), change.oldValue))
      report()
    }
    annotations.observe(observer)
    report()
    return () => annotations.unobserve(observer)
  }, [annotations, applyRemote, report])

  // My changes
  const onAnnotationEvent = React.useCallback((event: AnnotationEvent) => {
    if (event.type === "loaded") {
      loaded.current = true
      known.current.clear()
      editor.current?.exportAnnotations().then((items) => {
        items.forEach((item) => known.current.add(item.annotation.id))
        annotations.forEach((entry, id) => applyRemote(id, entry))
      })
      return
    }
    const id = event.annotation.id
    const until = echo.current.get(id)
    if (until && until > Date.now()) {
      if (event.type === "delete") known.current.delete(id)
      else known.current.add(id)
      return
    }
    echo.current.delete(id)
    if (event.type === "delete") {
      known.current.delete(id)
      if (annotations.has(id)) annotations.delete(id)
      return
    }
    known.current.add(id)
    const j = encodeValue(event.annotation)
    if (annotations.get(id)?.j === j) return
    annotations.set(id, { p: event.pageIndex, j, by: me.id, name: me.name, at: Date.now() })
  }, [annotations, applyRemote, me])

  // A new saved copy replaces the document; annotations are re-read from it
  React.useEffect(() => {
    loaded.current = false
  }, [revision])

  return (
    <PDFEditor
      ref={editor}
      className="h-full"
      src={`/api/files/${encodeURIComponent(fileId)}?v=${revision}`}
      fileName={fileName}
      annotationAuthor={me.name}
      showUpload={false}
      onAnnotationEvent={onAnnotationEvent}
      signatureFontsStylesheetUrl="https://fonts.googleapis.com/css2?family=Caveat&family=Dancing+Script&family=Great+Vibes&family=Pacifico&display=swap"
    />
  )
})
