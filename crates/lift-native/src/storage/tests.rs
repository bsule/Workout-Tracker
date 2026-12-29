use super::*;
use lift_domain::commands::Command;

fn note(text: &str) -> Command {
    Command::SetDayNote {
        date: "2026-01-01".into(),
        text: text.into(),
    }
}
fn memory() -> Store {
    Store::open(":memory:", "device".into(), "now".into()).unwrap()
}

#[test]
fn durable_receipt_and_payload_guard() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("store.sqlite");
    let path = path.to_str().unwrap();
    let command = note("keep me");
    let mut store = Store::open(path, "device".into(), "now".into()).unwrap();
    let receipt = store
        .execute(
            "one".into(),
            1,
            command.clone(),
            "now".into(),
            "2026-01-01".into(),
        )
        .unwrap();
    assert_eq!(receipt.revision, 1);
    drop(store);
    let mut store = Store::open(path, "device".into(), "now".into()).unwrap();
    assert_eq!(store.engine.snapshot().day_notes[0].text, "keep me");
    assert_eq!(
        store
            .execute("one".into(), 1, command, "now".into(), "2026-01-01".into())
            .unwrap()
            .revision,
        1
    );
    assert!(store
        .execute(
            "one".into(),
            1,
            Command::DeleteGym { id: 1 },
            "now".into(),
            "2026-01-01".into()
        )
        .is_err());
    assert_eq!(store.engine.revision, 1);
}

#[test]
fn remote_adoption_local_restore_undo_and_stale_retries() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("store.sqlite");
    let mut store = Store::open(path.to_str().unwrap(), "device".into(), "now".into()).unwrap();
    store
        .execute(
            "a".into(),
            1,
            note("original"),
            "now".into(),
            "2026-01-01".into(),
        )
        .unwrap();
    let original = store.capture().encode("now").unwrap();
    store
        .execute(
            "b".into(),
            1,
            note("new"),
            "now".into(),
            "2026-01-01".into(),
        )
        .unwrap();
    let first = store
        .replace_snapshot(&original, 1, 2, Some("etag-1".into()), "sync-time")
        .unwrap();
    assert_eq!(store.engine.generation, 2);
    assert_eq!(store.sync_state["dirty"], false);
    assert_eq!(store.sync_state["etag"], "etag-1");
    // A retry after a lost acknowledgement returns the commit it made.
    let again = store
        .replace_snapshot(&original, 1, 2, Some("etag-1".into()), "sync-time")
        .unwrap();
    assert_eq!(again.revision, first.revision);
    assert_eq!(store.engine.generation, 2);
    let undo = store.backup_bytes("undo").unwrap().unwrap();
    let undo_value = lift_codec::decode(&undo, 1024 * 1024).unwrap().0;
    assert_eq!(undo_value["day_notes"][0]["text"], "new");
    store
        .replace_snapshot(&undo, 2, 3, None, "restore-time")
        .unwrap();
    assert_eq!(store.sync_state["dirty"], true);
    assert_eq!(store.sync_state["etag"], "etag-1");
    assert_eq!(store.engine.snapshot().day_notes[0].text, "new");
    // The undo swapped the two, and a restore after it saves the user's data.
    let undo_note = |store: &Store| {
        let bytes = store.backup_bytes("undo").unwrap().unwrap();
        lift_codec::decode(&bytes, 1024 * 1024).unwrap().0["day_notes"][0]["text"].clone()
    };
    assert_eq!(undo_note(&store), "original");
    store
        .replace_snapshot(&undo, 3, 4, None, "restore-again")
        .unwrap();
    assert_eq!(undo_note(&store), "new");
    // A command committed before the replacements still returns its receipt.
    assert_eq!(
        store
            .execute(
                "a".into(),
                1,
                note("original"),
                "now".into(),
                "2026-01-01".into()
            )
            .unwrap()
            .revision,
        1
    );
    let stale = store
        .execute(
            "fresh".into(),
            1,
            note("x"),
            "now".into(),
            "2026-01-01".into(),
        )
        .unwrap_err();
    assert_eq!(stale.kind, crate::error::Kind::Stale);
    let stale = store
        .replace_snapshot(&original, 4, 999, Some("bad".into()), "now")
        .unwrap_err();
    assert_eq!(stale.kind, crate::error::Kind::Stale);
    assert!(store
        .replace_snapshot(b"corrupt", 4, 5, Some("bad".into()), "now")
        .is_err());
    drop(store);
    let store = Store::open(path.to_str().unwrap(), "device".into(), "now".into()).unwrap();
    assert_eq!(store.engine.generation, 4);
    assert_eq!(store.engine.revision, 5);
    assert_eq!(store.sync_state["etag"], "etag-1");
    assert_eq!(store.sync_state["dirty"], true);
}

/// After an undo the user is back on their own data, so the next restore must
/// save it. Trying one copy after another keeps the data from before the first.
#[test]
fn undoing_a_restore_never_costs_the_data_it_brought_back() {
    let mut store = memory();
    let text = |store: &Store| store.engine.snapshot().day_notes[0].text.clone();
    let undo_text = |store: &Store| {
        let bytes = store.backup_bytes("undo").unwrap().unwrap();
        crate::migration::readable(&bytes).unwrap().day_notes[0]
            .text
            .clone()
    };
    let mut copies = vec![];
    for (i, name) in ["file a", "file b", "mine"].into_iter().enumerate() {
        store
            .execute(format!("n{i}"), 1, note(name), "now".into(), "today".into())
            .unwrap();
        copies.push(store.capture().encode("now").unwrap());
    }
    let replace = |store: &mut Store, bytes: &[u8]| {
        let (generation, revision) = (store.engine.generation, store.engine.revision);
        store
            .replace_snapshot(bytes, generation, revision, None, "now")
            .unwrap();
    };
    replace(&mut store, &copies[0]);
    replace(&mut store, &copies[1]);
    assert_eq!(undo_text(&store), "mine");

    let undo = store.backup_bytes("undo").unwrap().unwrap();
    replace(&mut store, &undo);
    assert_eq!(text(&store), "mine");
    replace(&mut store, &copies[0]);
    assert_eq!(undo_text(&store), "mine");

    // A failed undo keeps the only copy of the data it was bringing back.
    let undo = store.backup_bytes("undo").unwrap().unwrap();
    store.db().execute_batch("CREATE TRIGGER fail_commit BEFORE INSERT ON receipts BEGIN SELECT RAISE(ABORT,'injected failure'); END;").unwrap();
    let (generation, revision) = (store.engine.generation, store.engine.revision);
    assert!(store
        .replace_snapshot(&undo, generation, revision, None, "now")
        .is_err());
    assert_eq!(undo_text(&store), "mine");
    store
        .db()
        .execute_batch("DROP TRIGGER fail_commit;")
        .unwrap();

    // Undo twice goes back and forth.
    for expected in ["mine", "file a", "mine"] {
        let undo = store.backup_bytes("undo").unwrap().unwrap();
        replace(&mut store, &undo);
        assert_eq!(text(&store), expected);
    }
}

#[test]
fn import_is_atomic_and_retryable() {
    let mut store = memory();
    let fixture: Value = serde_json::from_str(include_str!(
        "../../../../tests/engine-parity/json-import.json"
    ))
    .unwrap();
    let mut request = crate::ImportRequest {
        command_id: "import-one".into(),
        generation: 1,
        revision: 0,
        format: "json".into(),
        text: fixture["traces"][0]["data"].to_string(),
        replace: false,
        now: fixture["now"].as_str().unwrap().into(),
        today: fixture["today"].as_str().unwrap().into(),
    };
    store.db().execute_batch("CREATE TRIGGER fail_commit BEFORE INSERT ON receipts BEGIN SELECT RAISE(ABORT,'injected failure'); END;").unwrap();
    assert!(store.import_file(&request, None).is_err());
    assert_eq!(store.engine.revision, 0);
    assert!(store.engine.snapshot().sets.is_empty());
    assert!(store.receipt("import-one").unwrap().is_none());
    store
        .db()
        .execute_batch("DROP TRIGGER fail_commit;")
        .unwrap();
    let first = store.import_file(&request, None).unwrap();
    assert_eq!(store.engine.revision, 1);
    assert!(!store.engine.snapshot().sets.is_empty());
    assert_eq!(
        store.import_file(&request, None).unwrap().revision,
        first.revision
    );
    request.text = "invalid json".into();
    assert!(store.import_file(&request, None).is_err());
    assert_eq!(store.engine.revision, 1);
    request.command_id = "replacement".into();
    request.revision = 1;
    request.replace = true;
    assert!(store.import_file(&request, None).is_err());
    assert_eq!(store.engine.generation, 1);
    assert!(store.backup_bytes("undo").unwrap().is_none());
    // A replacing import retried after its acknowledgement was lost.
    request.text = fixture["traces"][0]["data"].to_string();
    let replaced = store.import_file(&request, None).unwrap();
    assert_eq!(store.engine.generation, 2);
    assert_eq!(
        store.import_file(&request, None).unwrap().revision,
        replaced.revision
    );
    assert!(store.backup_bytes("undo").unwrap().is_some());
}

#[test]
fn late_push_and_failed_replace_preserve_data_and_metadata() {
    let mut store = memory();
    store
        .execute("a".into(), 1, note("a"), "now".into(), "today".into())
        .unwrap();
    let old = store.capture().encode("now").unwrap();
    store
        .execute("b".into(), 1, note("b"), "now".into(), "today".into())
        .unwrap();
    store.acknowledge_push(1, 1, None, "etag-a", "now").unwrap();
    assert_eq!(store.sync_state["dirty"], true);
    let sync = store.sync_state.clone();
    store.backups_db().execute_batch("CREATE TRIGGER fail_backup BEFORE INSERT ON backups BEGIN SELECT RAISE(ABORT,'backup failure'); END;").unwrap();
    assert!(store
        .replace_snapshot(&old, 1, 2, Some("etag-remote".into()), "now")
        .is_err());
    assert_eq!(store.sync_state, sync);
    assert_eq!(store.engine.generation, 1);
    assert_eq!(store.engine.snapshot().day_notes[0].text, "b");
    assert!(store.backup_bytes("undo").unwrap().is_none());
    let stale = store
        .acknowledge_push(9, 2, Some("etag-a"), "etag-b", "now")
        .unwrap_err();
    assert_eq!(stale.kind, crate::error::Kind::Stale);
}

#[test]
fn daily_copy_keeps_its_age_while_previous_moves() {
    let mut store = memory();
    store.save_restore_point("2026-01-01T00:00:00Z").unwrap();
    store.save_restore_point("2026-01-01T01:00:00Z").unwrap();
    store.save_restore_point("2026-01-01T02:00:00Z").unwrap();
    assert_eq!(
        store.restore_points().unwrap()["bak2"]["savedAt"],
        "2026-01-01T00:00:00Z"
    );
    store.save_restore_point("2026-01-01T03:00:00Z").unwrap();
    let meta = store.restore_points().unwrap();
    assert_eq!(meta["bak"]["savedAt"], "2026-01-01T02:00:00Z");
    assert_eq!(meta["bak2"]["savedAt"], "2026-01-01T00:00:00Z");
    // A day later the newest copy that is a day old by then takes over. The
    // 02:00 and 03:00 copies are not, so the daily one stays.
    store.save_restore_point("2026-01-02T00:00:00Z").unwrap();
    assert_eq!(
        store.restore_points().unwrap()["bak2"]["savedAt"],
        "2026-01-01T00:00:00Z"
    );
    // After a week away the last state before the break is still at hand, as
    // the previous copy first and then as the daily one.
    store.save_restore_point("2026-01-09T00:00:00Z").unwrap();
    assert_eq!(
        store.restore_points().unwrap()["bak"]["savedAt"],
        "2026-01-02T00:00:00Z"
    );
    store.save_restore_point("2026-01-09T00:01:00Z").unwrap();
    assert_eq!(
        store.restore_points().unwrap()["bak2"]["savedAt"],
        "2026-01-02T00:00:00Z"
    );
    // A copy stamped by a clock that ran years ahead does not block the slot.
    store.save_restore_point("2040-01-01T00:00:00Z").unwrap();
    store.save_restore_point("2040-01-03T00:00:00Z").unwrap();
    for day in 10..14 {
        store
            .save_restore_point(&format!("2026-01-{day}T00:00:00Z"))
            .unwrap();
    }
    assert_eq!(
        store.restore_points().unwrap()["bak2"]["savedAt"],
        "2026-01-11T00:00:00Z"
    );
    assert!(store.save_restore_point("invalid").is_err());
}

/// Someone saving every 10 minutes for five days always has a copy that is
/// at least a day old, and never one more than two days old.
#[test]
fn a_day_old_copy_always_exists_after_the_first_day() {
    let mut store = memory();
    let start = lift_domain::prs::timestamp_checked("2026-01-01T00:00:00Z").unwrap();
    let hour = 3_600_000;
    for step in 0..(5 * 24 * 6) {
        let now = start + step * hour / 6;
        store
            .save_restore_point(&lift_domain::prs::iso_from_ms(now).unwrap())
            .unwrap();
        if now - start < 25 * hour {
            continue;
        }
        let meta = store.restore_points().unwrap();
        let saved = meta["bak2"]["savedAt"].as_str().unwrap();
        let age = now - lift_domain::prs::timestamp_checked(saved).unwrap();
        assert!(
            (24 * hour..=49 * hour).contains(&age),
            "daily copy is {} minutes old",
            age / 60_000
        );
    }
}

#[test]
fn restore_holds_the_daily_slot_for_its_own_save() {
    let mut store = memory();
    store
        .execute("a".into(), 1, note("a"), "now".into(), "today".into())
        .unwrap();
    store.save_restore_point("2026-01-01T00:00:00Z").unwrap();
    store.save_restore_point("2026-01-03T00:00:00Z").unwrap();
    let bytes = store.backup_bytes("current").unwrap().unwrap();
    store
        .replace_snapshot(&bytes, 1, 1, None, "2026-01-05T00:00:00Z")
        .unwrap();
    store.save_restore_point("2026-01-05T00:00:00Z").unwrap();
    // .bak2 did not take the minutes-old previous copy.
    assert!(store.restore_points().unwrap().get("bak2").is_none());
}

fn set_input(weight: f64, reps: f64) -> Value {
    json!({"weight":weight,"reps":reps})
}

#[test]
fn optimized_deletions_promote_records_and_survive_reopen_and_append() {
    use lift_domain::model::*;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("store.sqlite");
    let path = path.to_str().unwrap();
    let mut store = Store::open(path, "device".into(), "now".into()).unwrap();
    let mut snapshot = Snapshot::empty("device".into(), "now".into());
    snapshot.workouts.push(WorkoutRow {
        id: 1,
        date: "2026-01-01".into(),
        status: "done".into(),
        ..Default::default()
    });
    snapshot.workout_exercises.push(WorkoutExerciseRow {
        id: 2,
        workout_id: 1,
        exercise_id: 1,
        ..Default::default()
    });
    for i in 0..1100 {
        snapshot.sets.push(SetRow {
            id: 1000 + i,
            workout_exercise_id: 2,
            weight: Some(i as f64),
            reps: Some(5.0),
            order: i as i64,
            is_planned: i == 1099,
            ..Default::default()
        });
    }
    store.install_snapshot(snapshot, None, None).unwrap();
    store
        .execute(
            "verify".into(),
            1,
            Command::RecomputePrs,
            "now".into(),
            "today".into(),
        )
        .unwrap();
    for (step, ids) in [
        vec![2099],
        vec![2098],
        vec![1511, 1512],
        (1000..2098).collect(),
    ]
    .into_iter()
    .enumerate()
    {
        store
            .execute(
                format!("delete-{step}"),
                1,
                Command::DeleteSets { ids },
                "now".into(),
                "today".into(),
            )
            .unwrap();
        let mut expected = store.engine.snapshot().clone();
        lift_domain::prs::recompute(&mut expected, None);
        assert_eq!(store.engine.snapshot(), &expected);
        drop(store);
        store = Store::open(path, "device".into(), "now".into()).unwrap();
        assert_eq!(store.engine.snapshot(), &expected);
        let actual = store
            .engine
            .query(lift_domain::queries::Query::Workout { id: 1 });
        let fresh = lift_domain::queries::Indexes::build(store.engine.snapshot());
        assert_eq!(
            actual["data"],
            lift_domain::queries::query(
                store.engine.snapshot(),
                &fresh,
                lift_domain::queries::Query::Workout { id: 1 }
            )
        );
    }
    let added = store
        .execute(
            "append".into(),
            1,
            Command::AddSet {
                we_id: 2,
                input: set_input(100.0, 5.0),
            },
            "now".into(),
            "today".into(),
        )
        .unwrap();
    assert!(added.result["id"].as_u64().unwrap() > 2099);
    let expected = store.engine.snapshot().clone();
    drop(store);
    let store = Store::open(path, "device".into(), "now".into()).unwrap();
    assert_eq!(store.engine.snapshot(), &expected);
}

#[test]
fn reopen_after_mid_table_delete_keeps_order_without_rewriting() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("store.sqlite");
    let path = path.to_str().unwrap();
    let mut store = Store::open(path, "device".into(), "now".into()).unwrap();
    let mut n = 0;
    let mut cmd = |store: &mut Store, c: Command| {
        n += 1;
        store
            .execute(
                format!("c{n}"),
                store.engine.generation,
                c,
                "2026-01-01T00:00:00Z".into(),
                "2026-01-10".into(),
            )
            .unwrap()
    };
    let mut set_ids = vec![];
    for day in 1..=4 {
        let r = cmd(
            &mut store,
            Command::LogSet {
                date: format!("2026-01-0{day}"),
                exercise_id: 1,
                input: set_input(100.0 + day as f64, 5.0),
            },
        );
        set_ids.push(r.result["set_id"].as_u64().unwrap());
        for _ in 0..300 {
            let r = cmd(
                &mut store,
                Command::AddSet {
                    we_id: r.result["we_id"].as_u64().unwrap(),
                    input: set_input(50.0, 3.0),
                },
            );
            set_ids.push(r.result["id"].as_u64().unwrap());
        }
    }
    let before: Vec<u64> = store.engine.snapshot().sets.iter().map(|s| s.id).collect();
    let victim = set_ids[400];
    let written_before: i64 = store
        .db()
        .query_row("SELECT total_changes()", [], |r| r.get(0))
        .unwrap();
    cmd(&mut store, Command::DeleteSets { ids: vec![victim] });
    let written: i64 = store
        .db()
        .query_row("SELECT total_changes()", [], |r| r.get(0))
        .unwrap();
    // One delete, meta, receipt, and at most a few PR flag changes; never
    // the 800 rows after the deleted one.
    assert!(
        written - written_before < 20,
        "{}",
        written - written_before
    );
    // A set appended after the delete lands at the end on reopen.
    let we = store.engine.snapshot().workout_exercises[0].id;
    let added = cmd(
        &mut store,
        Command::AddSet {
            we_id: we,
            input: set_input(60.0, 2.0),
        },
    );
    let mut expected: Vec<u64> = before.into_iter().filter(|id| *id != victim).collect();
    expected.push(added.result["id"].as_u64().unwrap());
    let snapshot = store.engine.snapshot().clone();
    drop(store);
    let store = Store::open(path, "device".into(), "now".into()).unwrap();
    let reopened: Vec<u64> = store.engine.snapshot().sets.iter().map(|s| s.id).collect();
    assert_eq!(reopened, expected);
    assert_eq!(store.engine.snapshot(), &snapshot);
}

#[test]
fn newer_database_is_refused_without_writing() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("store.sqlite");
    {
        let db = Connection::open(&path).unwrap();
        db.execute_batch("PRAGMA user_version=99;").unwrap();
    }
    let err = Store::open(path.to_str().unwrap(), "d".into(), "n".into())
        .err()
        .unwrap();
    assert_eq!(err.kind, crate::error::Kind::TooNew);
}

#[test]
fn receipts_are_pruned_but_recent_retries_still_resolve() {
    let mut store = memory();
    for i in 0..(RECEIPTS_KEPT as u64 + PRUNE_EVERY * 2) {
        store
            .execute(
                format!("c{i}"),
                1,
                note(&format!("n{i}")),
                "now".into(),
                "today".into(),
            )
            .unwrap();
    }
    let count: i64 = store
        .db()
        .query_row("SELECT COUNT(*) FROM receipts", [], |r| r.get(0))
        .unwrap();
    assert!(count <= RECEIPTS_KEPT + PRUNE_EVERY as i64 + 1, "{count}");
    let last = RECEIPTS_KEPT as u64 + PRUNE_EVERY * 2 - 1;
    assert!(store.receipt(&format!("c{last}")).unwrap().is_some());
}

#[test]
fn duplicate_gym_names_are_dropped_on_open_and_stay_dropped() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("store.sqlite");
    let path = path.to_str().unwrap();
    {
        let mut s = Store::open(path, "d".into(), "now".into()).unwrap();
        s.execute(
            "g".into(),
            1,
            Command::CreateGym {
                name: "Golds".into(),
            },
            "now".into(),
            "today".into(),
        )
        .unwrap();
        // An earlier build stored the same name twice.
        s.db()
            .execute(
                "INSERT INTO records(kind,key,value,ordinal) VALUES('gyms','9',?,99)",
                [crate::rows::encode(&GymRow {
                    id: 9,
                    name: "Golds".into(),
                })],
            )
            .unwrap();
    }
    let s = Store::open(path, "d".into(), "now".into()).unwrap();
    assert_eq!(s.engine.snapshot().gyms.len(), 1);
    assert_eq!(s.engine.revision, 1);
    let left: i64 = s
        .db()
        .query_row("SELECT COUNT(*) FROM records WHERE kind='gyms'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(left, 1);
}

fn populated(path: &str) -> Snapshot {
    let mut store = Store::open(path, "device".into(), "now".into()).unwrap();
    let mut n = 0;
    let mut run = |store: &mut Store, c: Command| {
        n += 1;
        store
            .execute(
                format!("u{n}"),
                store.engine.generation,
                c,
                "2026-01-01T00:00:00Z".into(),
                "2026-01-10".into(),
            )
            .unwrap()
    };
    for day in 1..=5 {
        let r = run(
            &mut store,
            Command::LogSet {
                date: format!("2026-01-0{day}"),
                exercise_id: 1 + day % 2,
                input: json!({"weight":102.05812 + day as f64 * 0.1,"reps":5,"note":"ünï"}),
            },
        );
        let we = r.result["we_id"].as_u64().unwrap();
        run(
            &mut store,
            Command::AddSet {
                we_id: we,
                input: json!({"weight":null,"reps":null,"distance_m":1609.344,"time_seconds":0.30000000000000004}),
            },
        );
    }
    run(
        &mut store,
        Command::CreateGym {
            name: "Golds".into(),
        },
    );
    run(&mut store, note("day"));
    run(&mut store, Command::DeleteExercise { id: 1 });
    let id = store.engine.snapshot().sets[3].id;
    run(&mut store, Command::DeleteSets { ids: vec![id] });
    store.engine.snapshot().clone()
}

#[test]
fn verified_pr_flags_survive_reopen_for_the_append_path() {
    use std::sync::atomic::Ordering;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("store.sqlite");
    let path = path.to_str().unwrap();
    let before = populated(path);
    let we = before.workout_exercises.iter().last().unwrap().id;
    let mut store = Store::open(path, "device".into(), "now".into()).unwrap();
    let hits = lift_domain::prs::APPEND_FAST_PATH.load(Ordering::Relaxed);
    store
        .execute(
            "late".into(),
            1,
            Command::AddSet {
                we_id: we,
                input: json!({"weight":300.0,"reps":5}),
            },
            "2026-01-05T23:00:00Z".into(),
            "2026-01-10".into(),
        )
        .unwrap();
    assert!(lift_domain::prs::APPEND_FAST_PATH.load(Ordering::Relaxed) > hits);
    let mut full = store.engine.snapshot().clone();
    lift_domain::prs::recompute(&mut full, None);
    assert_eq!(&full, store.engine.snapshot());
}

/// Sync skips an upload when the data still encodes to the uploaded bytes, so
/// an untouched store must encode identically after it is reopened.
#[test]
fn acknowledged_data_encodes_identically_after_reopen() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("lift.db");
    let path = path.to_str().unwrap();
    let mut store = Store::open(path, "device".into(), "now".into()).unwrap();
    store
        .execute("a".into(), 1, note("kept"), "now".into(), "today".into())
        .unwrap();
    let bytes = store.capture().encode("stamp").unwrap();
    store.acknowledge_push(1, 1, None, "etag", "now").unwrap();
    drop(store);
    let store = Store::open(path, "device".into(), "later".into()).unwrap();
    assert_eq!(store.sync_state["dirty"], false);
    assert_eq!(store.sync_state["etag"], "etag");
    assert_eq!(store.capture().encode("stamp").unwrap(), bytes);
}

/// Whatever order restores, undos and edits come in, the data the user last
/// worked on or went back to is live or in the undo slot.
#[test]
fn no_order_of_restores_and_undos_loses_the_users_newest_data() {
    // Every sequence of five steps: edit, restore a, restore b, undo.
    for sequence in 0..4usize.pow(5) {
        let mut store = memory();
        let mut copies = vec![];
        for name in ["copy a", "copy b", "mine"] {
            store
                .execute(name.into(), 1, note(name), "now".into(), "today".into())
                .unwrap();
            copies.push(store.capture().encode("now").unwrap());
        }
        let mut mine = "mine".to_string();
        let mut steps = vec![];
        for i in 0..5u32 {
            let step = sequence / 4usize.pow(i) % 4;
            steps.push(["edit", "restore a", "restore b", "undo"][step]);
            let generation = store.engine.generation;
            if step == 0 {
                mine = format!("edit {i}");
                store
                    .execute(
                        mine.clone(),
                        generation,
                        note(&mine),
                        "now".into(),
                        "today".into(),
                    )
                    .unwrap();
                continue;
            }
            let bytes = match step {
                3 => store.backup_bytes("undo").unwrap(),
                n => Some(copies[n - 1].clone()),
            };
            let Some(bytes) = bytes else { continue };
            let revision = store.engine.revision;
            store
                .replace_snapshot(&bytes, generation, revision, None, "now")
                .unwrap();
            let live = &store.engine.snapshot().day_notes[0].text;
            // Going back to their own older data makes that the one to keep.
            if step == 3 && !live.starts_with("copy") {
                mine = live.clone();
            }
            let undo = store.backup_bytes("undo").unwrap().unwrap();
            let undo = &crate::migration::readable(&undo).unwrap().day_notes[0].text;
            assert!(
                live == &mine || undo == &mine,
                "{mine} is gone after {steps:?}: live {live}, undo {undo}"
            );
        }
    }
}
