//! `describe` against the TypeScript `parse` results in the shared fixtures.
use flate2::{write::GzEncoder, Compression};
use lift_codec::{describe, CodecError, Summary};
use serde_json::Value;
use std::io::Write;

const LIMIT: usize = 1 << 20;

fn gzip(raw: &[u8]) -> Vec<u8> {
    let mut g = GzEncoder::new(vec![], Compression::default());
    g.write_all(raw).unwrap();
    g.finish().unwrap()
}
/// What the TypeScript counting gives for a snapshot it has already parsed.
fn counts(s: &Value) -> Summary {
    let len = |key: &str| s[key].as_array().unwrap().len() as u32;
    Summary {
        exported_at: s["exported_at"].as_str().map(str::to_string),
        workout_count: len("workouts"),
        set_count: len("sets"),
        custom_exercise_count: s["exercises"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|e| e["is_custom"] == true)
            .count() as u32,
        gym_count: len("gyms"),
    }
}

#[test]
fn matches_the_typescript_parse() {
    let cases: Value =
        serde_json::from_str(include_str!("../../../tests/engine-parity/describe.json")).unwrap();
    for case in cases.as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let got = describe(&gzip(case["json"].as_str().unwrap().as_bytes()), LIMIT);
        if case["native"] == false {
            assert!(got.is_err(), "{name}: {got:?}");
            continue;
        }
        let e = &case["expected"];
        let n = |key: &str| e[key].as_u64().unwrap() as u32;
        let expected = Summary {
            exported_at: e["exportedAt"].as_str().map(str::to_string),
            workout_count: n("workoutCount"),
            set_count: n("setCount"),
            custom_exercise_count: n("customExerciseCount"),
            gym_count: n("gymCount"),
        };
        assert_eq!(got.unwrap(), expected, "{name}");
    }
}

#[test]
fn matches_typescript_migrations_and_current_saves() {
    let migrations: Value =
        serde_json::from_str(include_str!("../../../tests/engine-parity/migrations.json")).unwrap();
    for case in migrations.as_array().unwrap() {
        let bytes = gzip(case["input"].to_string().as_bytes());
        assert_eq!(
            describe(&bytes, LIMIT).unwrap(),
            counts(&case["expected"]),
            "schema {}",
            case["input"]["schema_version"]
        );
    }
    let commands: Value =
        serde_json::from_str(include_str!("../../../tests/engine-parity/commands.json")).unwrap();
    for step in commands["steps"].as_array().unwrap() {
        let snapshot = serde_json::from_value(step["expected"].clone()).unwrap();
        let bytes = lift_codec::encode_snapshot(&snapshot, "2026-01-01T00:00:00Z").unwrap();
        let mut expected = counts(&step["expected"]);
        expected.exported_at = Some("2026-01-01T00:00:00Z".into());
        assert_eq!(describe(&bytes, LIMIT).unwrap(), expected);
    }
}

#[test]
fn refuses_damaged_and_oversized_bytes() {
    let json = br#"{"schema_version":9,"exercises":[],"workouts":[],"sets":[],"gyms":[]}"#;
    let good = gzip(json);
    assert!(describe(&good, LIMIT).is_ok());
    for cut in [0, 1, 10, good.len() / 2, good.len() - 8, good.len() - 1] {
        assert!(matches!(
            describe(&good[..cut], LIMIT),
            Err(CodecError::Invalid(_))
        ));
    }
    let mut bad_crc = good.clone();
    let at = bad_crc.len() - 8;
    bad_crc[at] ^= 1;
    let mut trailing = good.clone();
    trailing.push(0);
    for bytes in [b"bad gzip".to_vec(), json.to_vec(), bad_crc, trailing] {
        assert!(matches!(
            describe(&bytes, LIMIT),
            Err(CodecError::Invalid(_))
        ));
    }
    // JSON.parse reads an unpaired surrogate, so parse() keeps those.
    let lone = br#"{"schema_version":9,"exported_at":"\ud800","exercises":[],"workouts":[],"sets":[],"gyms":[]}"#;
    assert!(describe(&gzip(lone), LIMIT).is_err());
    // Exactly the limit is allowed, one byte more is not.
    assert!(describe(&good, json.len()).is_ok());
    assert!(matches!(
        describe(&good, json.len() - 1),
        Err(CodecError::TooLarge)
    ));
    let bomb = gzip(&vec![b' '; 16 * LIMIT]);
    assert!(matches!(describe(&bomb, LIMIT), Err(CodecError::TooLarge)));
}
