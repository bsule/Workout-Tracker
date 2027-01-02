mod common;

use common::normalize;
use lift_domain::{
    model::Snapshot,
    queries::{query, Indexes, Query},
};

/// The fixture comes from `tests/lastTimeParity.test.ts`.
#[test]
fn matches_typescript_last_time_card() {
    let fixtures: serde_json::Value =
        serde_json::from_str(include_str!("../../../tests/engine-parity/last_time.json")).unwrap();
    for (index, case) in fixtures.as_array().unwrap().iter().enumerate() {
        let snapshot: Snapshot = serde_json::from_value(case["snapshot"].clone()).unwrap();
        let mut actual = query(
            &snapshot,
            &Indexes::build(&snapshot),
            Query::LastTime {
                exercise_id: case["exercise_id"].as_u64().unwrap(),
                date: case["date"].as_str().unwrap().into(),
            },
        );
        // Compared as numbers: JSON.stringify writes 100.0 as 100.
        let mut expected = case["expected"].clone();
        normalize(&mut actual);
        normalize(&mut expected);
        assert_eq!(actual, expected, "case {index}");
    }
}
