use super::*;
use crate::storage::backups_path;
use lift_domain::commands::Command;
use serde_json::json;
use std::path::PathBuf;

const NOW: &str = "2026-01-10T08:00:00Z";

fn log(store: &mut Store, day: u32) {
    let generation = store.engine.generation;
    store
        .execute(
            format!("log-{day}"),
            generation,
            Command::LogSet {
                date: format!("2026-01-{day:02}"),
                exercise_id: 1,
                input: json!({"weight":100.0 + f64::from(day),"reps":5,"note":"ünï"}),
            },
            NOW.into(),
            "2026-01-31".into(),
        )
        .unwrap();
}
fn open(path: &Path) -> Store {
    Store::open(path.to_str().unwrap(), "device".into(), NOW.into()).unwrap()
}
fn wal(path: &Path) -> PathBuf {
    PathBuf::from(format!("{}-wal", path.display()))
}
/// Copies the files as the document picker does: separately, with new names.
fn picked(path: &Path, dir: &Path) -> (PathBuf, PathBuf) {
    let (db, log) = (dir.join("a.sqlite"), dir.join("b.sqlite-wal"));
    std::fs::copy(path, &db).unwrap();
    std::fs::copy(wal(path), &log).unwrap();
    (db, log)
}

#[test]
fn reads_a_closed_database_and_leaves_the_file_alone() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("engine.sqlite");
    let mut store = open(&path);
    log(&mut store, 1);
    log(&mut store, 2);
    let expected = store.engine.snapshot().clone();
    drop(store);
    let before = std::fs::read(&path).unwrap();
    let names = || std::fs::read_dir(dir.path()).unwrap().count();
    let files = names();
    assert_eq!(read(&path, None, NOW).unwrap(), expected);
    assert_eq!(std::fs::read(&path).unwrap(), before);
    assert_eq!(names(), files, "the working copy was left behind");
}

#[test]
fn edits_still_in_the_wal_need_the_wal_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("engine.sqlite");
    let mut store = open(&path);
    log(&mut store, 1);
    let copies = tempfile::tempdir().unwrap();
    let (db, log_file) = picked(&path, copies.path());
    assert_eq!(
        &read(&db, Some(&log_file), NOW).unwrap(),
        store.engine.snapshot()
    );
    let alone = read(&db, None, NOW).unwrap_err();
    assert!(alone.message.contains("-wal file"), "{alone}");
}

#[test]
fn a_restore_point_makes_the_main_file_complete_by_itself() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("engine.sqlite");
    let mut store = open(&path);
    log(&mut store, 1);
    store.save_restore_point(NOW).unwrap();
    let copies = tempfile::tempdir().unwrap();
    let (db, _) = picked(&path, copies.path());
    assert_eq!(&read(&db, None, NOW).unwrap(), store.engine.snapshot());
    // Later edits go to the -wal file again, and the pair still reads whole.
    log(&mut store, 2);
    let (db, log_file) = picked(&path, copies.path());
    assert_eq!(read(&db, None, NOW).unwrap().workouts.len(), 1);
    assert_eq!(
        &read(&db, Some(&log_file), NOW).unwrap(),
        store.engine.snapshot()
    );
}

#[test]
fn refuses_files_that_are_not_a_readable_lift_database() {
    let dir = tempfile::tempdir().unwrap();
    let fails = |path: &Path| read(path, None, NOW).unwrap_err();

    let text = dir.path().join("text");
    std::fs::write(&text, "Date,Exercise\n".repeat(400)).unwrap();
    assert_eq!(fails(&text).message, NOT_LIFT);

    let other = dir.path().join("other");
    Connection::open(&other)
        .unwrap()
        .execute_batch("CREATE TABLE notes(id INTEGER);")
        .unwrap();
    assert_eq!(fails(&other).message, NOT_LIFT);

    let path = dir.path().join("engine.sqlite");
    let mut store = open(&path);
    log(&mut store, 1);
    drop(store);
    let version = |n: i64| {
        Connection::open(&path)
            .unwrap()
            .execute_batch(&format!("PRAGMA user_version={n};"))
            .unwrap();
    };
    version(DB_VERSION + 1);
    assert_eq!(fails(&path).kind, Kind::TooNew);
    version(DB_VERSION - 1);
    assert!(fails(&path).message.contains("old version"));
    version(DB_VERSION);

    // A row that does not decode, then a file cut short.
    Connection::open(&path)
        .unwrap()
        .execute_batch("UPDATE records SET value=x'00' WHERE kind='sets';")
        .unwrap();
    assert_eq!(fails(&path).message, DAMAGED);
    let bytes = std::fs::read(&path).unwrap();
    std::fs::write(&path, &bytes[..bytes.len() / 2]).unwrap();
    assert_eq!(fails(&path).message, DAMAGED);

    Connection::open(dir.path().join("cleared"))
        .unwrap()
        .execute_batch(&format!("CREATE TABLE records(x);CREATE TABLE meta(id);CREATE TABLE receipts(x);PRAGMA user_version={DB_VERSION};"))
        .unwrap();
    assert_eq!(fails(&dir.path().join("cleared")).message, DAMAGED);
}

#[test]
fn lists_and_reads_the_copies_in_a_backups_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("engine.sqlite");
    let mut store = open(&path);
    for day in 1..=3 {
        log(&mut store, day);
        store
            .save_restore_point(&format!("2026-01-0{day}T20:00:00Z"))
            .unwrap();
    }
    let before = store.capture().encode(NOW).unwrap();
    store.replace_snapshot(&before, 1, 3, None, NOW).unwrap();

    // Copied while the app is open, without its -wal file.
    let file = PathBuf::from(backups_path(path.to_str().unwrap()));
    let copies = tempfile::tempdir().unwrap();
    let (alone, log_file) = picked(&file, copies.path());
    let list = |wal: Option<&Path>| -> Vec<(String, u32)> {
        let wal = wal.map(|w| w.to_str().unwrap().to_string());
        crate::list_backups_file(alone.to_str().unwrap().into(), wal)
            .unwrap()
            .unwrap()
            .into_iter()
            .map(|c| (c.slot, c.workout_count))
            .collect()
    };
    let slots = |v: &[(&str, u32)]| -> Vec<(String, u32)> {
        v.iter().map(|(s, n)| (s.to_string(), *n)).collect()
    };
    // `next` holds the same save as `bak`, so it is not listed twice.
    assert_eq!(
        list(None),
        slots(&[("current", 3), ("bak", 2), ("bak2", 1)])
    );
    // The undo copy was written after the last save.
    assert_eq!(
        list(Some(&log_file)),
        slots(&[("undo", 3), ("current", 3), ("bak", 2), ("bak2", 1)])
    );

    let read_slot = |slot: &str| {
        crate::read_backups_file(
            alone.to_str().unwrap().into(),
            None,
            slot.into(),
            NOW.into(),
        )
    };
    let daily = read_slot("bak2").unwrap();
    assert_eq!(daily.last_workout_date.as_deref(), Some("2026-01-01"));
    assert!(read_slot("undo").is_err());

    // One damaged copy does not hide the others.
    Connection::open(&alone)
        .unwrap()
        .execute_batch("UPDATE backups SET bytes=x'00' WHERE slot='current';")
        .unwrap();
    assert_eq!(list(None)[0].0, "bak");

    // An engine database is not a backups file, and the other way around.
    drop(store);
    assert!(backups(&path, None).unwrap().is_none());
    assert_eq!(read(&alone, None, NOW).unwrap_err().message, NOT_LIFT);
}

#[test]
fn a_backups_file_without_copies_says_what_to_do() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("engine.sqlite");
    drop(open(&path));
    let file = PathBuf::from(backups_path(path.to_str().unwrap()));
    let empty = backups(&file, None).err().unwrap();
    assert!(empty.message.contains("-wal file"), "{empty}");
}

#[test]
fn a_picked_database_replaces_the_data_and_can_be_undone() {
    let dir = tempfile::tempdir().unwrap();
    let source = dir.path().join("engine.sqlite");
    let mut store = open(&source);
    log(&mut store, 1);
    log(&mut store, 2);
    let expected = store.engine.snapshot().clone();
    drop(store);

    let file =
        crate::read_database_file(source.to_str().unwrap().into(), None, NOW.into()).unwrap();
    assert_eq!((file.workout_count, file.set_count), (2, 2));
    assert_eq!(file.last_workout_date.as_deref(), Some("2026-01-02"));

    let mut target = open(&dir.path().join("target.sqlite"));
    log(&mut target, 9);
    target
        .replace_snapshot(&file.snapshot, 1, 1, None, NOW)
        .unwrap();
    assert_eq!(target.engine.snapshot().workouts, expected.workouts);
    assert_eq!(target.engine.snapshot().sets, expected.sets);
    let undo = target.backup_bytes("undo").unwrap().unwrap();
    let (undo, _) = lift_codec::decode_snapshot(&undo, 1 << 20).unwrap();
    assert_eq!(undo.workouts.iter().next().unwrap().date, "2026-01-09");

    // The JSON is what "add to my data" feeds the importer.
    let mut merged = open(&dir.path().join("merged.sqlite"));
    log(&mut merged, 9);
    for (n, sets) in [(1, 3), (2, 3)] {
        let request = crate::ImportRequest {
            command_id: format!("import-{n}"),
            generation: 1,
            revision: n,
            format: "json".into(),
            text: file.json.clone(),
            replace: false,
            now: NOW.into(),
            today: "2026-01-31".into(),
        };
        merged.import_file(&request, None).unwrap();
        assert_eq!(merged.engine.snapshot().sets.len(), sets);
    }
}
