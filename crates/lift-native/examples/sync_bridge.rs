//! Drives the real `NativeEngine` over stdin and stdout, one JSON object per
//! line, so `scripts/engine/sync-native.test.ts` can run the TypeScript sync
//! code against it. Snapshot bytes travel through files.
use lift_native::NativeEngine;
use serde_json::{json, Value};
use std::io::{BufRead, Write};

fn main() {
    let mut engine: Option<std::sync::Arc<NativeEngine>> = None;
    for line in std::io::stdin().lock().lines() {
        let request: Value = serde_json::from_str(&line.unwrap()).unwrap();
        let start = std::time::Instant::now();
        let reply = run(&mut engine, &request);
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        let reply = match reply {
            Ok(value) => json!({"ok": value, "ms": ms}),
            Err(error) => json!({"error": error}),
        };
        let mut out = std::io::stdout().lock();
        writeln!(out, "{reply}").unwrap();
        out.flush().unwrap();
    }
}

fn run(engine: &mut Option<std::sync::Arc<NativeEngine>>, r: &Value) -> Result<Value, String> {
    let text = |key: &str| r[key].as_str().unwrap_or_default().to_string();
    let number = |key: &str| r[key].as_u64().unwrap_or_default();
    let etag = |key: &str| r[key].as_str().map(str::to_string);
    let parse = |json: String| serde_json::from_str::<Value>(&json).map_err(|e| e.to_string());
    let fail = |e: lift_native::EngineError| e.to_string();
    if r["op"] == "open" {
        let opened = NativeEngine::open(
            text("path"),
            "device-native-1".into(),
            text("now"),
            r#"{"etag":null}"#.into(),
        )
        .map_err(fail)?;
        let counts = opened.query(r#"{"kind":"counts"}"#.into()).map_err(fail)?;
        *engine = Some(opened);
        return parse(counts);
    }
    let engine = engine.as_ref().ok_or("not open")?;
    Ok(match r["op"].as_str().unwrap_or_default() {
        "query" => parse(engine.query(r["query"].to_string()).map_err(fail)?)?,
        "execute" => parse(
            engine
                .execute(
                    text("id"),
                    number("generation"),
                    r["command"].to_string(),
                    text("now"),
                    text("today"),
                )
                .map_err(fail)?,
        )?,
        "import_file" => parse(
            engine
                .import_file_json(r["request"].to_string())
                .map_err(fail)?,
        )?,
        "prepare_upload" => {
            let u = engine.prepare_upload(text("now")).map_err(fail)?;
            std::fs::write(text("file"), &u.bytes).map_err(|e| e.to_string())?;
            json!({"generation": u.generation, "revision": u.revision, "etag": u.etag, "deviceId": u.device_id})
        }
        "replace_snapshot" => {
            let bytes = std::fs::read(text("file")).map_err(|e| e.to_string())?;
            parse(
                engine
                    .replace_snapshot(
                        bytes,
                        number("generation"),
                        number("revision"),
                        etag("etag"),
                        text("now"),
                    )
                    .map_err(fail)?,
            )?
        }
        "acknowledge_push" => {
            engine
                .acknowledge_push(
                    number("generation"),
                    number("revision"),
                    etag("expected"),
                    text("etag"),
                    text("now"),
                )
                .map_err(fail)?;
            Value::Null
        }
        "snapshot_bytes" => {
            let bytes = engine.snapshot_bytes(text("now")).map_err(fail)?;
            std::fs::write(text("file"), bytes).map_err(|e| e.to_string())?;
            Value::Null
        }
        "sync_state" => parse(engine.sync_state().map_err(fail)?)?,
        "save_restore_point" => {
            engine.save_restore_point(text("now")).map_err(fail)?;
            Value::Null
        }
        "backup_bytes" => match engine.backup_bytes(text("slot")).map_err(fail)? {
            Some(bytes) => {
                std::fs::write(text("file"), bytes).map_err(|e| e.to_string())?;
                json!(true)
            }
            None => json!(false),
        },
        "shutdown" => {
            engine.shutdown().map_err(fail)?;
            Value::Null
        }
        other => return Err(format!("unknown op {other}")),
    })
}
