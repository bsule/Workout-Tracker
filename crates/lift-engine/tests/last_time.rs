use lift_domain::{commands::Command, model::Snapshot, queries::Query};
use lift_engine::Engine;
use serde_json::{json, Value};

fn run(engine: &mut Engine, id: &str, command: Command) {
    let pending = engine
        .prepare(
            id.into(),
            command,
            "2026-03-15T12:00:00.000Z".into(),
            "2026-03-15".into(),
        )
        .unwrap();
    engine.publish(pending).unwrap();
}

fn log(engine: &mut Engine, id: &str, date: &str, exercise_id: u64, weight: u32) {
    run(
        engine,
        id,
        Command::LogSet {
            date: date.into(),
            exercise_id,
            input: json!({"weight":weight,"reps":5}),
        },
    );
}

fn last_time(engine: &Engine, exercise_id: u64) -> Value {
    engine.query(Query::LastTime {
        exercise_id,
        date: "2026-03-15".into(),
    })["data"]
        .clone()
}

#[test]
fn follows_saves_and_deletes() {
    let mut engine = Engine::new(Snapshot::empty("test".into(), "now".into()), 0, 1, 1001).unwrap();
    let empty = json!({"last":null,"top":[],"positions":[],"prefill":null});
    assert_eq!(last_time(&engine, 1), empty);

    log(&mut engine, "a", "2026-03-08", 1, 80);
    log(&mut engine, "b", "2026-03-10", 1, 90);
    log(&mut engine, "c", "2026-03-15", 1, 200);
    let before = last_time(&engine, 1);
    assert_eq!(before["last"]["date"], "2026-03-10");
    assert_eq!(before["prefill"], json!({"weight":90.0,"reps":5.0}));
    // Today's set is on screen already, and another exercise has no history.
    assert_eq!(before["top"][0]["weightKg"], 90.0);
    assert_eq!(last_time(&engine, 2), empty);

    // Save, delete, save: today never shows, and a deleted day goes at once.
    log(&mut engine, "d", "2026-03-15", 1, 210);
    assert_eq!(last_time(&engine, 1), before);
    let ids = vec![before["last"]["sets"][0]["id"].as_u64().unwrap()];
    run(&mut engine, "e", Command::DeleteSets { ids });
    let after = last_time(&engine, 1);
    assert_eq!(after["last"]["date"], "2026-03-08");
    assert_eq!(after["top"][0]["weightKg"], 80.0);
    log(&mut engine, "f", "2026-03-10", 1, 95);
    assert_eq!(last_time(&engine, 1)["last"]["date"], "2026-03-10");
}
