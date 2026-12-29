import { useState } from "react"
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native"
import * as DocumentPicker from "expo-document-picker"
import * as FileSystem from "expo-file-system/legacy"
import * as Sharing from "expo-sharing"
import { timestampedExportName } from "@lift/core/export"
import { writeFitnotesDbToCache } from "../exports/fitnotesDb"
import {
  previewFitnotesCsv,
  looksLikeJson,
  previewSnapshotJson,
  type ImportMode,
  type ImportResult,
} from "@lift/core/import"
import {
  listBackupsFile,
  readBackupsFile,
  readDatabaseFile,
  type BackupCopy,
  type DatabaseFile,
} from "../../modules/lift-engine"
import {
  backupCopyLabel,
  FILE_HEAD_BYTES,
  fileKind,
  pickedImport,
} from "../import/databaseFile"
import { restoreFromSnapshot } from "../store/restorePoints"
import { useAuth } from "../auth/AuthProvider"
import { useEngineDataApi } from "@lift/engine-client/react"
import { Button } from "../components/Button"
import { confirmOnce, useConfirmGate } from "../components/confirmOnce"
import { theme } from "../theme/theme"
import { dataScreenStyles } from "./dataScreenStyles"
import { formatTimestamp, recordDate } from "../format"
import { Card } from "../components/Card"

type PendingImport =
  | {
      kind: "snapshot"
      text: string
      workoutCount: number
      setCount: number
      customExerciseCount: number
      gymCount: number
      exportedAt: string | null
    }
  | {
      kind: "fitnotes"
      text: string
      rowCount: number
    }
  | {
      kind: "database"
      /** Adds to the device's data. */
      text: string
      /** Replaces it, settings included. */
      snapshot: Uint8Array
      /** The copy's time, for one out of a backups file. */
      savedAt: string | null
      /** Newer sets may be in a -wal file that was not picked. */
      mayMissSets: boolean
      workoutCount: number
      setCount: number
      customExerciseCount: number
      gymCount: number
      lastWorkoutDate: string | null
    }

/** A picked engine.sqlite.backups, until the user chooses one of its copies. */
interface PickedBackups {
  uri: string
  walUri: string | null
  copies: BackupCopy[]
}

const DETECTED: Record<PendingImport["kind"], string> = {
  snapshot: "Lift backup detected",
  database: "Lift database detected",
  fitnotes: "FitNotes export detected",
}

export function ImportExportScreen() {
  // One "Replace everything?" at a time: confirming two stacked alerts ran
  // two full wipe-and-load imports.
  const confirmGate = useConfirmGate()
  const { user } = useAuth()
  const dataApi = useEngineDataApi()

  const [busy, setBusy] = useState<
    null | "json" | "fitnotesdb" | "pick" | "import"
  >(null)
  const [pending, setPending] = useState<PendingImport | null>(null)
  const [backups, setBackups] = useState<PickedBackups | null>(null)
  const [mode, setMode] = useState<ImportMode>("merge")
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function shareFile(filename: string, body: string, mime: string) {
    const uri = (FileSystem.cacheDirectory ?? "") + filename
    await FileSystem.writeAsStringAsync(uri, body)
    await shareUri(uri, { mimeType: mime, UTI: undefined })
  }

  async function shareUri(uri: string, options: Sharing.SharingOptions) {
    const available = await Sharing.isAvailableAsync()
    if (!available) {
      Alert.alert(
        "Sharing unavailable",
        `File saved to ${uri}, but the share sheet isn't available on this device.`
      )
      return
    }
    await Sharing.shareAsync(uri, options)
  }

  // The engine always opens with its data API on mobile; say so rather than
  // let a tap do nothing if it ever does not.
  const NO_DATA_API = "Your data is not open yet. Close and reopen the app to try again."

  async function exportJson() {
    if (!dataApi) {
      setError(NO_DATA_API)
      return
    }
    setBusy("json")
    setError(null)
    try {
      const filename = timestampedExportName("json")
      const body = await dataApi.exportJson(user?.username ?? "")
      await shareFile(filename, body, "application/json")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed.")
    } finally {
      setBusy(null)
    }
  }

  async function exportFitnotesDb() {
    if (!dataApi) {
      setError(NO_DATA_API)
      return
    }
    setBusy("fitnotesdb")
    setError(null)
    try {
      const { uri, filename } = await writeFitnotesDbToCache(undefined, dataApi)
      await shareUri(uri, {
        mimeType: "application/zip",
        UTI: "public.zip-archive",
        dialogTitle: filename,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed.")
    } finally {
      setBusy(null)
    }
  }

  function previewDatabase(
    { json, snapshot, ...summary }: DatabaseFile,
    source: { savedAt: string | null; mayMissSets: boolean }
  ) {
    setPending({ kind: "database", text: json, snapshot, ...source, ...summary })
    setMode("merge")
  }

  async function pickCopy(from: PickedBackups, copy: BackupCopy) {
    setBusy("pick")
    setError(null)
    try {
      previewDatabase(await readBackupsFile(from.uri, from.walUri, copy.slot), {
        savedAt: copy.savedAt,
        mayMissSets: false,
      })
      setBackups(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read file.")
    } finally {
      setBusy(null)
    }
  }

  async function pickAndPreview() {
    setBusy("pick")
    setError(null)
    setResult(null)
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ["application/json", "text/csv", "text/comma-separated-values", "*/*"],
        copyToCacheDirectory: true,
        // A database and its -wal file go together.
        multiple: true,
      })
      if (res.canceled || !res.assets?.length) return
      // What the last pick showed must not stay up beside a new one's error.
      setPending(null)
      setBackups(null)
      const picked = pickedImport(
        await Promise.all(
          res.assets.map(async ({ uri, name }) => ({
            uri,
            name,
            kind: fileKind(
              await FileSystem.readAsStringAsync(uri, {
                encoding: FileSystem.EncodingType.Base64,
                position: 0,
                length: FILE_HEAD_BYTES,
              })
            ),
          }))
        )
      )
      if (picked.kind === "database") {
        const { uri, walUri } = picked
        const copies = await listBackupsFile(uri, walUri)
        if (copies) setBackups({ uri, walUri, copies })
        else
          previewDatabase(await readDatabaseFile(uri, walUri), {
            savedAt: null,
            mayMissSets: walUri == null,
          })
        return
      }
      const text = await FileSystem.readAsStringAsync(picked.uri)
      const looksJson = looksLikeJson(text)
      if (looksJson) {
        const p = previewSnapshotJson(text)
        if (p.format !== "lift-snapshot") {
          setError(
            p.reason ??
              "JSON file doesn't match the Lift backup format. Pick a file exported from Lift."
          )
          return
        }
        setPending({
          kind: "snapshot",
          text,
          workoutCount: p.workoutCount,
          setCount: p.setCount,
          customExerciseCount: p.customExerciseCount,
          gymCount: p.gymCount,
          exportedAt: p.exportedAt,
        })
      } else {
        const p = previewFitnotesCsv(text)
        if (p.format !== "fitnotes") {
          setError(
            "CSV header didn't match the FitNotes format. Headers required: Date, Exercise, Category, Weight (kg), Weight (lbs), Reps, Distance, Distance Unit, Time, Notes, Kind."
          )
          return
        }
        setPending({
          kind: "fitnotes",
          text,
          rowCount: p.rowCount,
        })
      }
      setMode("merge")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read file.")
    } finally {
      setBusy(null)
    }
  }

  async function runImport() {
    if (!pending) return
    if (!dataApi) {
      setError(NO_DATA_API)
      return
    }
    if (mode === "replace") {
      const ok = await confirmOnce(
        confirmGate,
        "Replace everything?",
        `This removes every workout, exercise, and set currently in the app, then loads the file. ${settingsNote(pending)} You can undo this in Backup & Restore.`,
        "Replace"
      )
      if (!ok) return
    }
    setBusy("import")
    setError(null)
    try {
      if (pending.kind === "database" && mode === "replace") {
        await restoreFromSnapshot(pending.snapshot)
        setResult({ imported: pending.setCount, exercisesCreated: [], errors: [] })
        setPending(null)
        return
      }
      const format = pending.kind === "fitnotes" ? "csv" : "json"
      const receipt = await dataApi.importFile(format, pending.text, mode === "replace")
      setResult(receipt.result as ImportResult)
      setPending(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.")
    } finally {
      setBusy(null)
    }
  }

  function clearResult() {
    setResult(null)
  }

  const exportDisabled = busy != null
  const importDisabled = busy != null

  return (
    // Pushed route with a native header, which already clears the status
    // bar. StaticSafeAreaView would pad the top a second time.
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <ScrollView contentContainerStyle={styles.wrap}>
        <Text style={styles.subtitle}>
          Save your workouts to a file, or bring them in from a Lift or
          FitNotes export. Cloud sync and restore points are under Backup &
          Restore.
        </Text>

        {error && <Text style={styles.error}>{error}</Text>}

        <Text style={styles.section}>Export</Text>
        <Card>
          <View style={{ gap: theme.spacing[2] }}>
            <Text style={styles.rowTitle}>Lift JSON backup</Text>
            <Text style={styles.help}>
              Full snapshot: workouts, custom exercises, saved gyms. Re-importable
              on Lift mobile or web.
            </Text>
          </View>
          <Button
            label={busy === "json" ? "Preparing…" : "Export JSON"}
            onPress={exportJson}
            disabled={exportDisabled}
          />
        </Card>

        <Card>
          <View style={{ gap: theme.spacing[2] }}>
            <Text style={styles.rowTitle}>FitNotes-compatible DB</Text>
            <Text style={styles.help}>
              A .fitnotesdb file you can side-load into FitNotes for iOS.
              Distance, time, notes, and exercise kind are all preserved.
            </Text>
          </View>
          <Button
            label={busy === "fitnotesdb" ? "Preparing…" : "Export FitNotes DB"}
            onPress={exportFitnotesDb}
            disabled={exportDisabled}
          />
        </Card>

        <Text style={styles.section}>Import</Text>
        <Card>
          <Text style={styles.help}>
            Pick a Lift JSON backup, a FitNotes CSV, engine.sqlite or
            engine.sqlite.backups. The format is detected automatically.
          </Text>
          <Button
            label={busy === "pick" ? "Reading…" : "Choose file"}
            onPress={pickAndPreview}
            disabled={importDisabled}
          />
        </Card>

        {backups && (
          <Card>
            <Text style={styles.rowTitle}>Choose a backup</Text>
            <View style={{ gap: theme.spacing[2] }}>
              {backups.copies.map((copy) => (
                <ModeRow
                  key={copy.slot}
                  title={copy.savedAt ? formatTimestamp(copy.savedAt) : "Unknown date"}
                  description={`${copy.workoutCount.toLocaleString()} workouts · ${copy.setCount.toLocaleString()} sets · ${backupCopyLabel(copy.slot)}`}
                  onSelect={() => void pickCopy(backups, copy)}
                  disabled={busy != null}
                />
              ))}
            </View>
            <Button
              label="Cancel"
              variant="secondary"
              onPress={() => setBackups(null)}
              disabled={busy != null}
            />
          </Card>
        )}

        {pending && (
          <Card>
            <Text style={styles.rowTitle}>
              {DETECTED[pending.kind]}
            </Text>
            {pending.kind !== "fitnotes" ? (
              <Text style={styles.help}>
                {pending.workoutCount.toLocaleString()} workouts ·{" "}
                {pending.setCount.toLocaleString()} sets ·{" "}
                {pending.customExerciseCount.toLocaleString()} custom exercises
                · {pending.gymCount.toLocaleString()} gyms
                {pending.kind === "database" && pending.lastWorkoutDate
                  ? ` · last workout ${recordDate(pending.lastWorkoutDate)}`
                  : ""}
                {pending.kind === "database" && pending.savedAt
                  ? ` · saved ${formatTimestamp(pending.savedAt)}`
                  : ""}
                {pending.kind === "snapshot" && pending.exportedAt
                  ? ` · exported ${formatTimestamp(pending.exportedAt)}`
                  : ""}
              </Text>
            ) : (
              <Text style={styles.help}>
                {pending.rowCount.toLocaleString()} sets ready to import.
              </Text>
            )}

            {pending.kind === "database" && pending.mayMissSets && (
              <Text style={styles.help}>
                Last workout missing? Cancel and pick engine.sqlite-wal too.
              </Text>
            )}

            <View style={{ gap: theme.spacing[2] }}>
              <ModeRow
                title="Add to my existing data"
                description="Merge: workouts on the same date and exercises with the same name are reused."
                checked={mode === "merge"}
                onSelect={() => setMode("merge")}
                disabled={busy === "import"}
              />
              <ModeRow
                title="Replace everything"
                description={`Wipes all current workouts, exercises, sets, and PRs. ${settingsNote(pending)} A recovery copy is saved in Backup & Restore.`}
                checked={mode === "replace"}
                onSelect={() => setMode("replace")}
                disabled={busy === "import"}
                destructive
              />
            </View>

            <View style={styles.actionsRow}>
              <Button
                label="Cancel"
                variant="secondary"
                style={{ flex: 1 }}
                onPress={() => setPending(null)}
                disabled={busy === "import"}
              />
              <Button
                label={
                  busy === "import"
                    ? mode === "replace"
                      ? "Replacing…"
                      : "Importing…"
                    : mode === "replace"
                      ? "Replace"
                      : "Import"
                }
                variant={mode === "replace" ? "destructive" : "primary"}
                style={{ flex: 1 }}
                onPress={runImport}
                disabled={busy === "import"}
              />
            </View>
          </Card>
        )}

        {result && (
          <Card>
            <Text style={styles.rowTitle}>
              {result.imported.toLocaleString()} sets imported
            </Text>
            {result.exercisesCreated.length > 0 && (
              <Text style={styles.help}>
                Created {result.exercisesCreated.length} new custom exercise
                {result.exercisesCreated.length === 1 ? "" : "s"}:{" "}
                {result.exercisesCreated.join(", ")}
              </Text>
            )}
            {result.errors.length > 0 && (
              <Text style={styles.help}>
                {result.errors.length} row
                {result.errors.length === 1 ? "" : "s"} skipped. First few:{" "}
                {result.errors
                  .slice(0, 3)
                  .map((e) => `row ${e.row}: ${e.message}`)
                  .join(" · ")}
              </Text>
            )}
            <Button label="Done" onPress={clearResult} />
          </Card>
        )}

        {busy === "import" && (
          <View style={styles.busyOverlay} pointerEvents="none">
            <ActivityIndicator size="large" color={theme.colors.foreground} />
          </View>
        )}
      </ScrollView>
    </View>
  )
}

/** What Replace does to settings. Only a database file carries them. */
function settingsNote(pending: PendingImport): string {
  return pending.kind === "database"
    ? "Settings come from the file too."
    : "Settings are kept."
}

function ModeRow({
  title,
  description,
  checked,
  onSelect,
  disabled,
  destructive,
}: {
  title: string
  description: string
  /** Leave out for a row that acts at once and has no radio button. */
  checked?: boolean
  onSelect: () => void
  disabled: boolean
  destructive?: boolean
}) {
  return (
    <Pressable
      onPress={onSelect}
      disabled={disabled}
      style={({ pressed }) => [
        styles.modeRow,
        checked && {
          borderColor: destructive
            ? theme.colors.destructive
            : theme.colors.foreground,
        },
        pressed && !disabled && { opacity: 0.85 },
        disabled && { opacity: 0.6 },
      ]}
    >
      {checked != null && (
        <View
          style={[
            styles.radio,
            checked && {
              backgroundColor: destructive
                ? theme.colors.destructive
                : theme.colors.foreground,
              borderColor: destructive
                ? theme.colors.destructive
                : theme.colors.foreground,
            },
          ]}
        />
      )}
      <View style={{ flex: 1 }}>
        <Text style={styles.modeTitle}>{title}</Text>
        <Text style={styles.help}>{description}</Text>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  ...dataScreenStyles,
  modeRow: {
    flexDirection: "row",
    gap: theme.spacing[3],
    alignItems: "flex-start",
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    padding: theme.spacing[3],
  },
  modeTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: "600",
    marginBottom: 2,
  },
  radio: {
    marginTop: 3,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: "transparent",
  },
  busyOverlay: {
    alignItems: "center",
    paddingVertical: theme.spacing[4],
  },
})
