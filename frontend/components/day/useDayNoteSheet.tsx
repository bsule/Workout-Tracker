"use client"

import { useCallback, useState } from "react"
import { getDayNoteQ, setDayNote } from "@/lib/store"
import { NoteSheet } from "@/components/ui/NoteSheet"

/** The day note popup of one date: `openNote` and the sheet to render. */
export function useDayNoteSheet(date: string) {
  // Tied to the date it was opened on, so a date change drops it, like mobile.
  const [note, setNote] = useState({
    date,
    open: false,
    mode: "view" as "view" | "edit",
    draft: "",
    original: "",
  })

  const openNote = useCallback(
    (mode: "view" | "edit") => {
      const n = getDayNoteQ(date)
      setNote({ date, open: true, mode, draft: n, original: n })
    },
    [date]
  )

  const noteSheet = (
    <NoteSheet
      open={note.open && note.date === date}
      mode={note.mode}
      title="Day notes"
      placeholder="How did today go?"
      original={note.original}
      draft={note.draft}
      onChangeDraft={(draft) => setNote((s) => ({ ...s, draft }))}
      onEdit={() => setNote((s) => ({ ...s, mode: "edit" }))}
      onClose={() => setNote((s) => ({ ...s, open: false }))}
      onSave={() => setDayNote(note.date, note.draft.trim())}
    />
  )

  return { openNote, noteSheet }
}
