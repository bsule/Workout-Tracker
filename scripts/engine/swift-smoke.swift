import Foundation

let info = engineInfo()
precondition(info.protocolVersion == 1)
precondition(!info.engineVersion.isEmpty)
print("Swift → UniFFI → Rust compatibility smoke passed")

// Real durable command/query round-trip through generated object bindings.
let database = FileManager.default.temporaryDirectory
  .appendingPathComponent("lift-smoke-\(UUID().uuidString).sqlite").path
do {
let engine = try NativeEngine.open(path: database, deviceId: "swift-smoke", now: "2026-01-01T12:00:00.000Z", legacyJson: "{\"etag\":null}")
let command = "{\"op\":\"set_day_note\",\"date\":\"2026-01-01\",\"text\":\"from Swift\"}"
let receipt = try engine.execute(commandId: "swift-one", generation: 1, commandJson: command,
  now: "2026-01-01T12:00:00.000Z", today: "2026-01-01")
precondition(receipt.contains("swift-one"))
let result = try engine.query(queryJson: "{\"kind\":\"day_note\",\"date\":\"2026-01-01\"}")
precondition(result.contains("from Swift"))
let retried = try engine.execute(commandId: "swift-one", generation: 1, commandJson: command,
  now: "2026-01-01T12:00:00.000Z", today: "2026-01-01")
precondition(receipt == retried)
do {
  _ = try engine.execute(commandId: "swift-stale", generation: 9, commandJson: command,
    now: "2026-01-01T12:00:00.000Z", today: "2026-01-01")
  preconditionFailure("stale generation was accepted")
} catch EngineError.Stale {
}
try engine.shutdown()
}
try FileManager.default.removeItem(atPath: database)
print("Swift → Rust → SQLite durable command/query smoke passed")

do {
  let database = FileManager.default.temporaryDirectory.appendingPathComponent("lift-replace-\(UUID().uuidString).sqlite").path
  let engine = try NativeEngine.open(path: database, deviceId: "swift-replace", now: "2026-01-01T12:00:00.000Z", legacyJson: "{\"etag\":null}")
  let command = "{\"op\":\"set_day_note\",\"date\":\"2026-01-01\",\"text\":\"before restore\"}"
  _ = try engine.execute(commandId: "initial", generation: 1, commandJson: command, now: "now", today: "2026-01-01")
  let bytes = try engine.snapshotBytes(now: "2026-01-01T12:00:00.000Z")
  precondition(!bytes.isEmpty)
  let summary = try describeSnapshot(bytes: bytes)
  precondition(summary?.exportedAt == "2026-01-01T12:00:00.000Z" && summary?.setCount == 0)
  let unreadable = try describeSnapshot(bytes: Data([1, 2, 3]))
  precondition(unreadable == nil)
  _ = try engine.replaceSnapshot(bytes: bytes, generation: 1, revision: 1, remoteEtag: "swift-etag", now: "sync-time")
  let state = try engine.syncState()
  precondition(state.contains("swift-etag"))
  let undo = try engine.backupBytes(slot: "undo")
  precondition(undo != nil)
  _ = try engine.replaceSnapshot(bytes: undo!, generation: 2, revision: 2, remoteEtag: nil, now: "restore-time")
  let restored = try engine.syncState()
  precondition(restored.contains("\"dirty\":true"))
  precondition(restored.contains("swift-etag"))
  try engine.shutdown()
  try FileManager.default.removeItem(atPath: database)
}
print("Swift → Rust binary snapshot, remote adoption and local restore smoke passed")
