//! Reads an `engine.sqlite` or `engine.sqlite.backups` the user picked in
//! Files, for the import screen.
//! It works on a private copy: opening a database writes to it, and the picked
//! file may be the user's only backup.
use crate::error::{Fail, Kind, Result};
use crate::storage::{Store, DB_VERSION};
use lift_domain::model::Snapshot;
use rusqlite::{Connection, OptionalExtension};
use std::path::Path;

const NOT_LIFT: &str = "This file is not a Lift database.";
const DAMAGED: &str = "This Lift database is damaged and could not be read.";

const NO_DATA: &str =
    "This file has no data on its own. Pick it together with the -wal file next to it.";

/// A private copy of the picked files, removed when dropped.
struct Picked {
    dir: tempfile::TempDir,
    has_wal: bool,
}
impl Picked {
    /// `wal` is the `-wal` file that was beside `db`, holding edits SQLite had
    /// not moved into it yet. Without it those edits are absent, and nothing
    /// in `db` says so.
    fn copy(db: &Path, wal: Option<&Path>) -> Result<Self> {
        // Beside the picked copy: Android has no writable system temp folder.
        let parent = db.parent().ok_or("Database needs a parent directory")?;
        let dir = tempfile::Builder::new()
            .prefix("lift-import-")
            .tempdir_in(parent)
            .map_err(|e| e.to_string())?;
        std::fs::copy(db, dir.path().join("picked.sqlite")).map_err(|e| e.to_string())?;
        if let Some(wal) = wal {
            std::fs::copy(wal, dir.path().join("picked.sqlite-wal")).map_err(|e| e.to_string())?;
        }
        Ok(Self {
            dir,
            has_wal: wal.is_some(),
        })
    }
    fn path(&self) -> std::path::PathBuf {
        self.dir.path().join("picked.sqlite")
    }
    /// Opens the copy once SQLite finds no damage in it.
    fn open(&self) -> Result<Connection> {
        let db = Connection::open(self.path())?;
        let health: String = db
            .query_row("PRAGMA quick_check(1)", [], |r| r.get(0))
            .map_err(|e| match e.sqlite_error_code() {
                Some(rusqlite::ErrorCode::NotADatabase) => Fail::from(NOT_LIFT),
                _ => plain(e.into()),
            })?;
        if health != "ok" {
            return Err(Fail::corrupt(DAMAGED));
        }
        Ok(db)
    }
}
fn tables(db: &Connection, names: &str) -> Result<i64> {
    Ok(db.query_row(
        &format!("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ({names})"),
        [],
        |r| r.get(0),
    )?)
}

/// The data in the picked `engine.sqlite`.
pub fn read(db: &Path, wal: Option<&Path>, now: &str) -> Result<Snapshot> {
    let picked = Picked::copy(db, wal)?;
    check(&picked.open()?, picked.has_wal)?;
    let path = picked.path();
    let path = path.to_str().ok_or("Invalid path")?;
    let store = Store::open_at(path, ":memory:", "import".into(), now.into()).map_err(plain)?;
    let mut snapshot = store.engine.snapshot().clone();
    lift_domain::prs::recompute(&mut snapshot, None);
    Ok(snapshot)
}

/// One restore point inside a picked `engine.sqlite.backups`.
pub struct BackupCopy {
    pub slot: String,
    pub saved_at: Option<String>,
    pub snapshot: Snapshot,
}

/// Every readable restore point, newest first, or None when the picked file
/// is not a restore points file. Damaged copies are left out. Copies with the
/// same data are listed once.
pub fn backups(db: &Path, wal: Option<&Path>) -> Result<Option<Vec<BackupCopy>>> {
    let picked = Picked::copy(db, wal)?;
    let db = picked.open()?;
    if tables(&db, "'backups'")? != 1 || tables(&db, "'records','meta'")? != 0 {
        return Ok(None);
    }
    let mut stmt = db.prepare("SELECT slot,bytes,metadata FROM backups")?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Vec<u8>>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| plain(e.into()))?;
    if rows.is_empty() {
        return Err(if picked.has_wal {
            "This backups file has no copies in it yet."
        } else {
            NO_DATA
        }
        .into());
    }
    let mut out: Vec<BackupCopy> = vec![];
    let mut failure = Fail::corrupt(DAMAGED);
    for (slot, bytes, metadata) in rows {
        match crate::migration::readable(&bytes) {
            Ok(snapshot) => {
                let saved_at = serde_json::from_str::<serde_json::Value>(&metadata)
                    .ok()
                    .and_then(|v| v["savedAt"].as_str().map(str::to_string));
                out.push(BackupCopy {
                    slot,
                    saved_at,
                    snapshot,
                });
            }
            Err(f) if f.kind == Kind::TooNew => failure = too_new(),
            Err(_) => {}
        }
    }
    if out.is_empty() {
        return Err(failure);
    }
    // `next` and `bak2` can hold one save. The slot people know goes first.
    out.sort_by(|a, b| {
        b.saved_at
            .cmp(&a.saved_at)
            .then_with(|| (a.slot == "next").cmp(&(b.slot == "next")))
    });
    out.dedup_by(|b, a| a.saved_at == b.saved_at && a.snapshot == b.snapshot);
    Ok(Some(out))
}

/// Refuses anything `Store::open_at` would treat as a new, empty database.
fn check(db: &Connection, has_wal: bool) -> Result<()> {
    if tables(db, "'records','meta','receipts'")? != 3 {
        let any: i64 = db.query_row("SELECT COUNT(*) FROM sqlite_master", [], |r| r.get(0))?;
        // A young database can still have everything in its -wal file.
        return Err(if any == 0 && !has_wal {
            NO_DATA
        } else {
            NOT_LIFT
        }
        .into());
    }
    let version: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version > DB_VERSION {
        return Err(too_new());
    }
    if version < DB_VERSION {
        return Err("This database is from an old version of Lift that can no longer be read. Export a JSON backup instead.".into());
    }
    let meta: Option<i64> = db
        .query_row("SELECT 1 FROM meta WHERE id=1", [], |r| r.get(0))
        .optional()?;
    if meta.is_none() {
        return Err(Fail::corrupt(DAMAGED));
    }
    Ok(())
}
fn too_new() -> Fail {
    Fail::too_new("This database is from a newer version of Lift. Update the app, then try again.")
}
/// The store's own messages talk about the data on this device.
fn plain(f: Fail) -> Fail {
    match f.kind {
        Kind::TooNew => too_new(),
        Kind::Corrupt => Fail::corrupt(DAMAGED),
        _ => f,
    }
}

#[cfg(test)]
mod tests;
