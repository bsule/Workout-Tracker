//! Browser worker binding. Persistence remains asynchronous in the host;
//! prepared writes stay invisible until the host confirms durable commit.
use lift_domain::{model::Snapshot, table::Table};
use lift_engine::{Engine, Prepared};
use wasm_bindgen::prelude::*;
fn error(e: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&e.to_string())
}
#[wasm_bindgen]
pub struct BrowserEngine {
    engine: Engine,
    pending: Option<Prepared>,
}
#[wasm_bindgen]
impl BrowserEngine {
    /// `ordinals_json`, optional, gives each table's stored ordinals in row
    /// order (`{"sets":[0,1,5],...}`); without it rows are numbered from 0.
    /// Later writes continue from these, so pass what storage holds.
    #[wasm_bindgen(constructor)]
    pub fn new(
        snapshot_json: &str,
        revision: u32,
        generation: u32,
        next_id: f64,
        ordinals_json: Option<String>,
    ) -> Result<BrowserEngine, JsValue> {
        if !next_id.is_finite()
            || next_id < 1.0
            || next_id.fract() != 0.0
            || next_id > 9_007_199_254_740_991.0
        {
            return Err(error("Invalid allocator"));
        }
        let mut snapshot: Snapshot = serde_json::from_str(snapshot_json).map_err(error)?;
        if let Some(ordinals) = ordinals_json {
            let ordinals: std::collections::HashMap<String, Vec<i64>> =
                serde_json::from_str(&ordinals).map_err(error)?;
            fn renumber<T: Clone>(
                t: &mut Table<T>,
                ords: Option<&Vec<i64>>,
            ) -> Result<(), JsValue> {
                let Some(ords) = ords else { return Ok(()) };
                if ords.len() != t.len() || ords.windows(2).any(|w| w[0] >= w[1]) {
                    return Err(error("Invalid stored ordinals"));
                }
                *t = Table::from_ordered(ords.iter().copied().zip(t.iter().cloned()));
                Ok(())
            }
            renumber(&mut snapshot.exercises, ordinals.get("exercises"))?;
            renumber(&mut snapshot.workouts, ordinals.get("workouts"))?;
            renumber(
                &mut snapshot.workout_exercises,
                ordinals.get("workout_exercises"),
            )?;
            renumber(&mut snapshot.sets, ordinals.get("sets"))?;
            renumber(&mut snapshot.gyms, ordinals.get("gyms"))?;
            renumber(&mut snapshot.day_notes, ordinals.get("day_notes"))?;
        }
        Ok(Self {
            engine: Engine::new(snapshot, revision.into(), generation.into(), next_id as u64)
                .map_err(error)?,
            pending: None,
        })
    }
    pub fn query(&self, query_json: &str) -> Result<String, JsValue> {
        let query = serde_json::from_str(query_json).map_err(error)?;
        serde_json::to_string(&self.engine.query(query)).map_err(error)
    }
    pub fn prepare(
        &mut self,
        command_id: String,
        command_json: &str,
        now: String,
        today: String,
    ) -> Result<String, JsValue> {
        if self.pending.is_some() {
            return Err(error("A durable commit is already pending"));
        }
        let command = serde_json::from_str(command_json).map_err(error)?;
        let pending = self
            .engine
            .prepare(command_id, command, now, today)
            .map_err(error)?;
        let writes = lift_engine::write_set(&self.engine, &pending).map_err(error)?;
        let result = serde_json::to_string(&writes).map_err(error)?;
        self.pending = Some(pending);
        Ok(result)
    }
    pub fn publish(&mut self, command_id: &str) -> Result<String, JsValue> {
        if self
            .pending
            .as_ref()
            .is_none_or(|p| p.receipt.command_id != command_id)
        {
            return Err(error("No matching prepared commit"));
        }
        let receipt = self
            .engine
            .publish(self.pending.take().unwrap())
            .map_err(error)?;
        serde_json::to_string(&receipt).map_err(error)
    }
    pub fn discard(&mut self, command_id: &str) -> Result<(), JsValue> {
        if self
            .pending
            .as_ref()
            .is_none_or(|p| p.receipt.command_id != command_id)
        {
            return Err(error("No matching prepared commit"));
        }
        self.pending = None;
        Ok(())
    }
}
