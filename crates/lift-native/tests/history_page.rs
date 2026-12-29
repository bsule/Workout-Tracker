//! History pages against the implementation they replaced, byte for byte, on
//! random datasets. Lives in this crate because it always has serde_json's
//! `preserve_order`, so key order is the one the apps receive.
use lift_domain::{
    model::*,
    queries::{estimate_one_rm, Query},
};
use lift_engine::Engine;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

/// The earlier `Indexes::history_page`, kept as the reference.
fn reference(s: &Snapshot, id: u64, offset: usize, limit: usize) -> (usize, Vec<Value>) {
    let mut workouts = HashMap::new();
    for (i, w) in s.workouts.iter().enumerate() {
        workouts.insert(w.id, i);
    }
    let mut by_exercise: HashMap<u64, Vec<usize>> = HashMap::new();
    for (i, we) in s.workout_exercises.iter().enumerate() {
        by_exercise.entry(we.exercise_id).or_default().push(i);
    }
    let mut set_rows: HashMap<u64, Vec<usize>> = HashMap::new();
    for (i, set) in s.sets.iter().enumerate() {
        set_rows.entry(set.workout_exercise_id).or_default().push(i);
    }
    for rows in set_rows.values_mut() {
        rows.sort_by_key(|i| s.sets[*i].order);
    }

    let mut dates = std::collections::BTreeSet::new();
    for i in by_exercise.get(&id).into_iter().flatten() {
        let we = &s.workout_exercises[*i];
        let Some(w) = workouts.get(&we.workout_id).map(|i| &s.workouts[*i]) else {
            continue;
        };
        if w.status != "planned"
            && set_rows
                .get(&we.id)
                .is_some_and(|rows| rows.iter().any(|i| !s.sets[*i].is_planned))
        {
            dates.insert(w.date.as_str());
        }
    }
    let total = dates.len();
    let selected: HashSet<_> = dates.into_iter().rev().skip(offset).take(limit).collect();
    let mut days: BTreeMap<String, Value> = BTreeMap::new();
    for i in by_exercise.get(&id).into_iter().flatten() {
        let we = &s.workout_exercises[*i];
        let Some(w) = workouts.get(&we.workout_id).map(|i| &s.workouts[*i]) else {
            continue;
        };
        if w.status == "planned" || !selected.contains(w.date.as_str()) {
            continue;
        }
        let mut sets: Vec<&SetRow> = set_rows
            .get(&we.id)
            .into_iter()
            .flatten()
            .map(|i| &s.sets[*i])
            .collect();
        sets.retain(|s| !s.is_planned);
        sets.sort_by_key(|s| (s.order, s.id));
        if sets.is_empty() {
            continue;
        }
        let mut position = 0;
        let rows: Vec<_> = sets
            .into_iter()
            .map(|s| {
                if s.weight.is_some() && s.reps.is_some() {
                    position += 1;
                }
                let mut v = serde_json::to_value(s).unwrap();
                let obj = v.as_object_mut().unwrap();
                obj.remove("workout_exercise_id");
                obj.remove("created_at");
                obj.remove("is_planned");
                obj.insert(
                    "position".into(),
                    json!(if s.weight.is_some() && s.reps.is_some() {
                        position
                    } else {
                        0
                    }),
                );
                obj.insert(
                    "estimated_one_rm".into(),
                    json!(estimate_one_rm(s.weight, s.reps)),
                );
                v
            })
            .collect();
        let day = days
            .entry(w.date.clone())
            .or_insert_with(|| json!({"date":w.date,"note":"","sets":[]}));
        day["sets"].as_array_mut().unwrap().extend(rows);
        let note = we.note.trim();
        if !note.is_empty() {
            let old = day["note"].as_str().unwrap();
            day["note"] = json!(if old.is_empty() {
                note.to_string()
            } else {
                format!("{old} / {note}")
            });
        }
    }
    (total, days.into_values().rev().collect())
}

struct Random(u64);
impl Random {
    fn below(&mut self, n: u64) -> u64 {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1);
        (self.0 >> 33) % n
    }
    fn pick<'a, T>(&mut self, items: &'a [T]) -> &'a T {
        &items[self.below(items.len() as u64) as usize]
    }
    /// Ids in no particular order, so they disagree with table order.
    fn ids(&mut self, n: u64) -> Vec<u64> {
        let mut ids: Vec<u64> = (1..=n).collect();
        for i in (1..ids.len()).rev() {
            ids.swap(i, self.below(i as u64 + 1) as usize);
        }
        ids
    }
}

fn dataset(r: &mut Random) -> Snapshot {
    const NUMBERS: [Option<f64>; 10] = [
        None,
        Some(0.0),
        Some(-0.0),
        Some(1.0),
        Some(5.0),
        Some(0.30000000000000004),
        Some(61.23496995),
        Some(1e-7),
        Some(1e21),
        Some(f64::MAX),
    ];
    const NOTES: [&str; 6] = ["", "", "  ", " felt good ", "a / b", "\"q\"\n\u{e9}\u{1}"];
    let mut s = Snapshot::empty("device".into(), "now".into());
    // Every few datasets has more days than one page holds.
    let large = r.below(20) == 0;
    let days = if large { 400 } else { 1 + r.below(12) };
    let workouts = if large { 350 } else { r.below(16) };
    for id in r.ids(workouts) {
        let day = r.below(days);
        s.workouts.push(WorkoutRow {
            id,
            date: format!("20{:02}-{:02}-01", 10 + day / 12, 1 + day % 12),
            status: r
                .pick(&["done", "done", "in_progress", "", "planned"])
                .to_string(),
            ..Default::default()
        });
    }
    let wes = if large { 600 } else { r.below(30) };
    for id in r.ids(wes) {
        s.workout_exercises.push(WorkoutExerciseRow {
            id,
            // Some point at no workout.
            workout_id: 1 + r.below(workouts + 2),
            exercise_id: 1 + r.below(2),
            order: r.below(3) as i64,
            note: r.pick(&NOTES).to_string(),
        });
    }
    let sets = r.below(wes * 4 + 1);
    for id in r.ids(sets) {
        s.sets.push(SetRow {
            id,
            workout_exercise_id: 1 + r.below(wes + 2),
            weight: *r.pick(&NUMBERS),
            reps: *r.pick(&NUMBERS),
            distance_m: *r.pick(&NUMBERS),
            distance_unit_display: r.pick(&["", "km", "mi"]).to_string(),
            time_seconds: *r.pick(&NUMBERS),
            is_planned: r.below(4) == 0,
            is_pr: r.below(2) == 0,
            was_pr: r.below(2) == 0,
            is_position_pr: r.below(2) == 0,
            was_position_pr: r.below(2) == 0,
            note: r.pick(&NOTES).to_string(),
            order: r.below(4) as i64 - 1,
            created_at: "2026-01-01T00:00:00.000Z".into(),
        });
    }
    s
}

#[test]
fn history_replies_match_the_reference_byte_for_byte() {
    assert_eq!(json!({"b":1,"a":2}).to_string(), r#"{"b":1,"a":2}"#);
    let mut r = Random(1);
    for case in 0..2000 {
        let snapshot = dataset(&mut r);
        let engine = Engine::new(snapshot.clone(), 7, 3, 1).unwrap();
        for _ in 0..8 {
            // Exercise 3 has no rows.
            let exercise_id = 1 + r.below(3);
            let offset = *r.pick(&[0, 0, 1, 2, 5, 100, 200, 1000]);
            let limit = *r.pick(&[0, 1, 2, 3, 99, 100, 101, usize::MAX]);
            let (total, items) = reference(&snapshot, exercise_id, offset, limit.min(100));
            let expected =
                json!({"revision":7,"generation":3,"data":{"total":total,"items":items}})
                    .to_string();
            let query = || Query::History {
                exercise_id,
                offset,
                limit,
            };
            let context = format!("case {case}, exercise {exercise_id}, {offset}+{limit}");
            assert_eq!(engine.query_json(query()).unwrap(), expected, "{context}");
            assert_eq!(engine.query(query()).to_string(), expected, "{context}");
        }
    }
}
