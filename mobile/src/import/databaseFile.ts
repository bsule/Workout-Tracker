/**
 * Telling apart the files picked on the import screen. Lift's own database
 * shows up in the Files app as `engine.sqlite`, with the newest edits
 * sometimes still in `engine.sqlite-wal` beside it, so both can be picked at
 * once. Files are told apart by their first bytes: Files renames copies, and
 * the picker saves each one under a random name.
 */
export type FileKind =
  | "database"
  | "wal"
  /** Holds no data: an empty -wal file, or the engine.sqlite-shm index. */
  | "extra"
  | "text"

/** Bytes `fileKind` needs from the start of a file. */
export const FILE_HEAD_BYTES = 16

/** `head` is the start of the file in base64. */
export function fileKind(head: string): FileKind {
  const bytes = globalThis.atob(head)
  if (bytes.startsWith("SQLite format 3\0")) return "database"
  // The last byte is the checksum byte order: 0x82 or 0x83.
  if (bytes.startsWith("\x37\x7f\x06\x82") || bytes.startsWith("\x37\x7f\x06\x83")) return "wal"
  if (bytes === "" || bytes.startsWith("\x18\xe2\x2d\x00")) return "extra"
  return "text"
}

export type PickedImport =
  | { kind: "text"; uri: string }
  | { kind: "database"; uri: string; walUri: string | null }

/** The one import a pick stands for. Throws a message for the user. */
export function pickedImport(files: { uri: string; kind: FileKind }[]): PickedImport {
  const databases = files.filter((f) => f.kind === "database")
  const wals = files.filter((f) => f.kind === "wal")
  const texts = files.filter((f) => f.kind === "text")
  // Selecting everything named engine.sqlite is fine; so is one empty file,
  // which the text path explains.
  if (files.length === 1 && files[0].kind === "extra") return { kind: "text", uri: files[0].uri }
  if (databases.length === 1 && wals.length <= 1 && texts.length === 0) {
    return { kind: "database", uri: databases[0].uri, walUri: wals[0]?.uri ?? null }
  }
  if (texts.length === 1 && files.length === 1) return { kind: "text", uri: texts[0].uri }
  if (wals.length > 0 && databases.length === 0) {
    throw new Error("Pick engine.sqlite together with its engine.sqlite-wal file.")
  }
  throw new Error("Pick one file, or engine.sqlite and its engine.sqlite-wal file together.")
}
