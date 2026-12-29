/**
 * Telling apart the files picked on the import screen. Lift's own databases
 * show up in the Files app as `engine.sqlite` and `engine.sqlite.backups`,
 * with the newest edits sometimes still in a `-wal` file beside each, so the
 * two can be picked at once. Files are told apart by their first bytes: Files renames copies, and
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

/** Lift's own names. A copy may carry another one, which says nothing. */
const LIFT_DATABASES = ["engine.sqlite", "engine.sqlite.backups"]

/** The one import a pick stands for. Throws a message for the user. */
export function pickedImport(files: { uri: string; name: string; kind: FileKind }[]): PickedImport {
  const databases = files.filter((f) => f.kind === "database")
  const wals = files.filter((f) => f.kind === "wal")
  const texts = files.filter((f) => f.kind === "text")
  // Selecting every file of one database is fine; so is one empty file,
  // which the text path explains.
  if (files.length === 1 && files[0].kind === "extra") return { kind: "text", uri: files[0].uri }
  if (databases.length === 1 && wals.length <= 1 && texts.length === 0) {
    const [db] = databases
    const wal = wals[0]
    // The other database's -wal file would damage the copy being read.
    if (
      wal &&
      LIFT_DATABASES.includes(db.name) &&
      LIFT_DATABASES.some((name) => name !== db.name && wal.name === `${name}-wal`)
    ) {
      throw new Error(`${wal.name} belongs to another file. Pick ${db.name}-wal with ${db.name}.`)
    }
    return { kind: "database", uri: db.uri, walUri: wal?.uri ?? null }
  }
  if (texts.length === 1 && files.length === 1) return { kind: "text", uri: texts[0].uri }
  if (wals.length > 0 && databases.length === 0) {
    throw new Error("A -wal file only works together with the database next to it. Pick both.")
  }
  if (databases.length > 1) {
    throw new Error("Pick one at a time: engine.sqlite or engine.sqlite.backups, each with its own -wal file.")
  }
  throw new Error("Pick one file, or a database and its -wal file together.")
}

/** What each copy in a backups file is, in Backup & Restore's words. */
export function backupCopyLabel(slot: string): string {
  switch (slot) {
    case "current":
      return "Latest save"
    case "bak":
      return "Save before the latest"
    case "bak2":
      return "Daily restore point"
    case "undo":
      return "Before last restore"
    default:
      return "Older save"
  }
}
