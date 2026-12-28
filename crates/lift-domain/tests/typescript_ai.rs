mod common;
use common::normalize;
use lift_domain::{
    ai,
    commands::{apply_command, Command, Context},
    model::Snapshot,
};
#[test]
fn matches_ai_plan_parsing_and_application() {
    let f: serde_json::Value =
        serde_json::from_str(include_str!("../../../tests/engine-parity/ai.json")).unwrap();
    let plan = ai::parse(f["raw"].as_str().unwrap()).unwrap();
    let mut actual = plan.clone();
    let mut expected = f["plan"].clone();
    normalize(&mut actual);
    normalize(&mut expected);
    assert_eq!(actual, expected);
    let mut snapshot: Snapshot = serde_json::from_value(f["initial"].clone()).unwrap();
    let mut ctx = Context {
        now: f["now"].as_str().unwrap().into(),
        today: f["today"].as_str().unwrap().into(),
        next_id: f["next_id"].as_u64().unwrap(),
    };
    let result = apply_command(
        &mut snapshot,
        Command::ApplyAiPlan {
            plan,
            unit: "lb".into(),
        },
        &mut ctx,
    )
    .unwrap();
    assert_eq!(result, f["result"]);
    let expected: Snapshot = serde_json::from_value(f["expected"].clone()).unwrap();
    assert_eq!(snapshot, expected);
}
#[test]
fn invalid_ai_responses_are_rejected() {
    assert!(ai::parse("prose only").is_err());
    assert!(ai::parse("{}").is_err());
    assert!(ai::parse("null").is_err());
}
