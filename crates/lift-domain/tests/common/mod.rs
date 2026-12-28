/// Compares numbers as floats, so `1` and `1.0` are equal.
pub fn normalize(v: &mut serde_json::Value) {
    match v {
        serde_json::Value::Number(n) => {
            if let Some(n) = n.as_f64() {
                *v = serde_json::json!(n)
            }
        }
        serde_json::Value::Array(a) => {
            for v in a {
                normalize(v)
            }
        }
        serde_json::Value::Object(o) => {
            for v in o.values_mut() {
                normalize(v)
            }
        }
        _ => {}
    }
}
