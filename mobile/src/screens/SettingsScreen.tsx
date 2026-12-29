import { useEffect, useState } from "react"
import {
  LayoutAnimation,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native"
import { Ionicons } from "@expo/vector-icons"
import {
  hasCloudConflict,
  loadSyncClock,
  subscribeSyncClock,
} from "@lift/core/sync/syncClock"
import { useWorkoutApi } from "@lift/engine-client/react"
import { useAuth } from "../auth/AuthProvider"
import { ApiError } from "../auth/api"
import { Button } from "../components/Button"
import { alertOnce, useConfirmGate } from "../components/confirmOnce"
import { PopupModal } from "../components/PopupModal"
import { StaticSafeAreaView } from "../components/StaticSafeAreaView"
import { EXPAND_ANIM } from "../anim"
import { theme } from "../theme/theme"
import { overlayCardStyles } from "../components/OverlayCard"
import { settingsPageStyles } from "./settings/GeneralSettingsScreen"
import { useSettings, useWeightUnit } from "../settings/SettingsProvider"
import { Card } from "../components/Card"
import { formatCutoff } from "../restTimer"
import { NavRow, SettingsGroup } from "../components/SettingRows"

type ProfileField = "username" | "email"

export function SettingsScreen({ navigation }: any) {
  const { user, logout, updateProfile } = useAuth()
  const api = useWorkoutApi()
  const unit = useWeightUnit()
  const { firstDayOfWeek, restTimerEnabled, restTimerCutoffS } = useSettings()

  // A refused push shows a dot here, because the automatic sync that hit it
  // runs in the background and the choice lives on the Import / Export screen.
  const [cloudConflict, setCloudConflict] = useState(() => hasCloudConflict())
  useEffect(() => {
    void loadSyncClock().then(() => setCloudConflict(hasCloudConflict()))
    return subscribeSyncClock(() => setCloudConflict(hasCloudConflict()))
  }, [])

  const [recomputeBusy, setRecomputeBusy] = useState(false)
  const [recomputeStatus, setRecomputeStatus] = useState<
    | { kind: "ok" | "error"; msg: string }
    | null
  >(null)

  // One confirm at a time: a double tap stacked two, and confirming both ran
  // the action twice (two full PR recomputes, two logout requests).
  const confirmGate = useConfirmGate()

  function recomputePrs() {
    alertOnce(
      confirmGate,
      "Recompute all PRs?",
      "This clears every PR mark (current and historical) and re-derives them from your set history.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Recompute",
          onPress: async () => {
            setRecomputeBusy(true)
            setRecomputeStatus(null)
            try {
              const res = await api.recomputePrs()
              // The status line appears under the button and grows the card.
              LayoutAnimation.configureNext(EXPAND_ANIM)
              setRecomputeStatus({
                kind: "ok",
                msg: `Recomputed PRs across ${res.recomputed} exercises.`,
              })
            } catch (e) {
              LayoutAnimation.configureNext(EXPAND_ANIM)
              setRecomputeStatus({
                kind: "error",
                msg: e instanceof Error ? e.message : "Failed.",
              })
            } finally {
              setRecomputeBusy(false)
            }
          },
        },
      ]
    )
  }

  function confirmLogout() {
    alertOnce(confirmGate, "Log out?", "You can log back in at any time.", [
      { text: "Cancel", style: "cancel" },
      { text: "Log out", style: "destructive", onPress: () => void logout() },
    ])
  }

  // `editingField` outlives `editorOpen`, so the card keeps its title and text
  // while it fades out.
  const [editingField, setEditingField] = useState<ProfileField | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function openEditor(field: ProfileField) {
    setEditingField(field)
    setEditorOpen(true)
    setDraft(field === "username" ? user?.username ?? "" : user?.email ?? "")
    setError(null)
  }
  function closeEditor() {
    setEditorOpen(false)
  }
  async function saveProfile() {
    // Fading out after a save: a second tap must not save again.
    if (!editorOpen || !editingField) return
    const trimmed = draft.trim()
    if (!trimmed) return
    setBusy(true)
    setError(null)
    try {
      await updateProfile({ [editingField]: trimmed } as Partial<{
        username: string
        email: string
      }>)
      closeEditor()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Failed to save.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <StaticSafeAreaView>
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.colors.background }}
        contentContainerStyle={styles.wrap}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.section}>Account</Text>
        <Card>
          <EditableRow
            label="Username"
            value={user?.username ?? "-"}
            onPress={() => openEditor("username")}
          />
          <EditableRow
            label="Email"
            value={user?.email ?? "-"}
            onPress={() => openEditor("email")}
          />
        </Card>

        <Text style={styles.section}>Preferences</Text>
        <SettingsGroup inset>
          <NavRow
            icon="options-outline"
            title="General"
            subtitle={`${unit} · Week starts ${firstDayOfWeek === 1 ? "Monday" : "Sunday"}`}
            onPress={() => navigation.navigate("GeneralSettings")}
          />
          <NavRow
            icon="barbell-outline"
            title="Set logger"
            subtitle="PRs, rest times, and timers in the set list"
            onPress={() => navigation.navigate("SetLoggerSettings")}
          />
          <NavRow
            icon="timer-outline"
            title="Rest timer"
            subtitle={
              restTimerEnabled
                ? `On · Hides after ${formatCutoff(restTimerCutoffS)}`
                : "Off"
            }
            onPress={() => navigation.navigate("RestTimerSettings")}
          />
        </SettingsGroup>

        <Text style={styles.section}>Categories</Text>
        <SettingsGroup inset>
          <NavRow
            icon="color-palette-outline"
            title="Customize categories"
            subtitle="Names and colors"
            onPress={() => navigation.navigate("CategoryStyles")}
          />
        </SettingsGroup>

        <Text style={styles.section}>Data</Text>
        <SettingsGroup inset>
          <NavRow
            icon="cloud-outline"
            title="Backup & Restore"
            subtitle="Cloud sync and restore points"
            // Cloud sync lives on this screen, so an open conflict flags it.
            badge={cloudConflict}
            onPress={() => navigation.navigate("BackupRestore")}
          />
          <NavRow
            icon="swap-vertical-outline"
            title="Import / Export"
            subtitle="Lift JSON and FitNotes files"
            onPress={() => navigation.navigate("ImportExport")}
          />
        </SettingsGroup>

        <Text style={styles.section}>Gyms</Text>
        <SettingsGroup inset>
          <NavRow
            icon="location-outline"
            title="Manage gyms"
            subtitle="Rename or remove saved gyms"
            onPress={() => navigation.navigate("Gyms")}
          />
        </SettingsGroup>

        <Text style={styles.section}>Maintenance</Text>
        <Card>
          <Text style={styles.maintenanceHelp}>
            Clears every PR mark and re-derives them from your set history.
            Useful if PRs got out of sync.
          </Text>
          <Button
            label={recomputeBusy ? "Recomputing…" : "Recompute PRs"}
            variant="secondary"
            onPress={recomputePrs}
            disabled={recomputeBusy}
          />
          {recomputeStatus && (
            <Text
              style={
                recomputeStatus.kind === "ok"
                  ? styles.statusOk
                  : styles.modalError
              }
            >
              {recomputeStatus.msg}
            </Text>
          )}
        </Card>

        <View style={{ marginTop: theme.spacing[6] }}>
          <Button label="Log out" variant="destructive" onPress={confirmLogout} />
        </View>
      </ScrollView>

      <ProfileEditorModal
        visible={editorOpen}
        field={editingField}
        draft={draft}
        busy={busy}
        error={error}
        onChangeDraft={setDraft}
        onCancel={closeEditor}
        onSave={saveProfile}
      />
    </StaticSafeAreaView>
  )
}

function EditableRow({
  label,
  value,
  onPress,
}: {
  label: string
  value: string
  onPress: () => void
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
    >
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowValueGroup}>
        <Text style={styles.rowValue} numberOfLines={1}>
          {value}
        </Text>
        <Ionicons
          name="pencil"
          size={14}
          color={theme.colors.muted}
        />
      </View>
    </Pressable>
  )
}

function ProfileEditorModal({
  visible,
  field,
  draft,
  busy,
  error,
  onChangeDraft,
  onCancel,
  onSave,
}: {
  visible: boolean
  field: ProfileField | null
  draft: string
  busy: boolean
  error: string | null
  onChangeDraft: (s: string) => void
  onCancel: () => void
  onSave: () => void
}) {
  const title = field === "email" ? "Edit email" : "Edit username"
  const canSave = draft.trim().length > 0 && !busy
  return (
    <PopupModal visible={visible} title={title} onClose={onCancel}>
      <TextInput
        value={draft}
        onChangeText={onChangeDraft}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={field === "email" ? "email-address" : "default"}
        placeholderTextColor={theme.colors.muted}
        style={styles.modalInput}
      />
      {error && <Text style={styles.modalError}>{error}</Text>}
      <View style={styles.modalActions}>
        <Button
          label="Cancel"
          variant="secondary"
          onPress={onCancel}
          style={{ flex: 1 }}
        />
        <Button
          label={busy ? "Saving…" : "Save"}
          onPress={onSave}
          disabled={!canSave}
          style={{ flex: 1 }}
        />
      </View>
    </PopupModal>
  )
}

const styles = StyleSheet.create({
  ...settingsPageStyles,
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: theme.spacing[3],
  },
  rowLabel: { color: theme.colors.muted, fontSize: theme.fontSize.sm },
  rowValue: { flexShrink: 1, color: theme.colors.foreground, fontSize: theme.fontSize.base, fontWeight: "600" },
  rowValueGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1,
  },
  modalInput: { ...overlayCardStyles.input, fontSize: theme.fontSize.base },
  modalError: {
    color: theme.colors.destructive,
    fontSize: theme.fontSize.xs,
  },
  modalActions: overlayCardStyles.actions,
  maintenanceHelp: {
    color: theme.colors.muted,
    fontSize: theme.fontSize.xs,
    lineHeight: 17,
  },
  statusOk: {
    color: theme.colors.secondary,
    fontSize: theme.fontSize.xs,
  },
})
