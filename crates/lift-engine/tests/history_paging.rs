use lift_domain::{commands::Command, model::Snapshot, queries::Query};
use lift_engine::Engine;
use serde_json::json;

#[test]
fn isolated_preparations_share_untouched_tables_and_return_committed_prs() {
    let mut engine = Engine::new(Snapshot::empty("test".into(), "now".into()), 0, 1, 1001).unwrap();
    let pending = engine
        .prepare(
            "set".into(),
            Command::LogSet {
                date: "2026-01-01".into(),
                exercise_id: 1,
                input: json!({"weight":50,"reps":5}),
            },
            "2026-01-01T12:00:00.000Z".into(),
            "2026-01-01".into(),
        )
        .unwrap();
    assert_eq!(pending.receipt.result["set"]["is_pr"], true);
    engine.publish(pending).unwrap();
    let before = engine.snapshot().clone();
    let note = engine
        .prepare(
            "note".into(),
            Command::SetDayNote {
                date: "2026-01-01".into(),
                text: "hello".into(),
            },
            "now".into(),
            "2026-01-01".into(),
        )
        .unwrap();
    assert!(before.sets.shares_storage_with(&note.snapshot.sets));
    assert!(before.workouts.shares_storage_with(&note.snapshot.workouts));
    assert!(!before
        .day_notes
        .shares_storage_with(&note.snapshot.day_notes));
    let writes = lift_engine::write_set(&engine, &note).unwrap();
    assert_eq!(writes.rows.len(), 1);
    assert_eq!(writes.rows[0].table, "day_notes");
    engine.publish(note).unwrap();
    assert!(before.day_notes.is_empty());
    assert_eq!(
        engine.query(Query::DayNote {
            date: "2026-01-01".into()
        })["data"],
        "hello"
    );
    let set_id = engine.snapshot().sets[0].id;
    let updated = engine
        .prepare(
            "edit".into(),
            Command::UpdateSet {
                set_id,
                patch: json!({"weight":60}),
            },
            "now".into(),
            "2026-01-01".into(),
        )
        .unwrap();
    assert!(!before.sets.shares_storage_with(&updated.snapshot.sets));
    assert_eq!(before.sets[0].weight, Some(50.0));
    assert_eq!(updated.receipt.result["is_pr"], true);
}
