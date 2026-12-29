//! Reads an `engine.sqlite` the user picked in Files, for the import screen.
//! It works on a private copy: opening a database writes to it, and the picked
//! file may be the user's only backup.
use crate::error::{Fail, Kind, Result};
use crate::storage::{Store, DB_VERSION};
use lift_domain::model::Snapshot;
use rusqlite::{Connection, OptionalExtension};
use std::path::Path;

const NOT_LIFT: &str = "This file is not a Lift database.";
const DAMAGED: &str = "This Lift database is damaged and could not be read.";

/// The data in the database at `db`. `wal` is the `engine.sqlite-wal` file
/// that was beside it, holding edits SQLite had not moved into `db` yet.
/// Without it those edits are absent, and nothing in `db` says so.
pub fn read(db: &Path, wal: Option<&Path>, now: &str) -> Result<Snapshot> {
    // Beside the picked copy: Android has no writable system temp folder.
    let parent = db.parent().ok_or("Database needs a parent directory")?;
    let dir = tempfile::Builder::new()
        .prefix("lift-import-")
        .tempdir_in(parent)
        .map_err(|e| e.to_string())?;
    let copy = dir.path().join("engine.sqlite");
    std::fs::copy(db, &copy).map_err(|e| e.to_string())?;
    if let Some(wal) = wal {
        std::fs::copy(wal, dir.path().join("engine.sqlite-wal")).map_err(|e| e.to_string())?;
    }
    let path = copy.to_str().ok_or("Invalid path")?;
    check(path, wal.is_some())?;
    let store = Store::open_at(path, ":memory:", "import".into(), now.into()).map_err(plain)?;
    let mut snapshot = store.engine.snapshot().clone();
    lift_domain::prs::recompute(&mut snapshot, None);
    Ok(snapshot)
}

/// Refuses anything `Store::open_at` would treat as a new, empty database.
fn check(path: &str, has_wal: bool) -> Result<()> {
    let db = Connection::open(path)?;
    let health: String = db
        .query_row("PRAGMA quick_check(1)", [], |r| r.get(0))
        .map_err(|e| match e.sqlite_error_code() {
            Some(rusqlite::ErrorCode::NotADatabase) => Fail::from(NOT_LIFT),
            _ => plain(e.into()),
        })?;
    if health != "ok" {
        return Err(Fail::corrupt(DAMAGED));
    }
    let tables = |names: &str| -> Result<i64> {
        Ok(db.query_row(
            &format!("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ({names})"),
            [],
            |r| r.get(0),
        )?)
    };
    if tables("'records','meta','receipts'")? != 3 {
        if tables("'backups'")? == 1 {
            return Err(
                "This file holds Lift's restore points. Pick the file named engine.sqlite.".into(),
            );
        }
        let any: i64 = db.query_row("SELECT COUNT(*) FROM sqlite_master", [], |r| r.get(0))?;
        return Err(if any == 0 && !has_wal {
            // A young database can still have everything in its -wal file.
            "This file has no data on its own. Pick engine.sqlite and engine.sqlite-wal together."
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
