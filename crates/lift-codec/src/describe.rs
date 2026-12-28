//! The few values a cloud preview shows, read without building the rows.
use crate::{gunzip_member, invalid, CodecError};
use lift_domain::model::SCHEMA_VERSION;
use serde::de::{value::MapAccessDeserializer, Deserializer, MapAccess, Visitor};
use serde::Deserialize;

#[derive(Debug, PartialEq)]
pub struct Summary {
    pub exported_at: Option<String>,
    pub workout_count: u32,
    pub set_count: u32,
    pub custom_exercise_count: u32,
    pub gym_count: u32,
}

/// A `T` written as a JSON object. A derived struct alone also reads an array.
struct Object<T>(T);
impl<'de, T: Deserialize<'de>> Deserialize<'de> for Object<T> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct V<T>(std::marker::PhantomData<T>);
        impl<'de, T: Deserialize<'de>> Visitor<'de> for V<T> {
            type Value = Object<T>;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("an object")
            }
            fn visit_map<A: MapAccess<'de>>(self, map: A) -> Result<Object<T>, A::Error> {
                T::deserialize(MapAccessDeserializer::new(map)).map(Object)
            }
        }
        d.deserialize_map(V(std::marker::PhantomData))
    }
}

/// A row that is only counted. It takes no memory, so neither does its table.
#[derive(Deserialize)]
struct Row {}
#[derive(Deserialize)]
struct Exercise {
    #[serde(default, deserialize_with = "lift_domain::lenient::boolean")]
    is_custom: bool,
}
/// The v4 to v5 migration trims `notes`, so anything but text fails there.
#[derive(Deserialize)]
struct Workout {
    #[serde(rename = "notes")]
    _notes: Option<String>,
}
#[derive(Deserialize)]
struct Document {
    schema_version: Option<u64>,
    exported_at: Option<String>,
    exercises: Vec<Object<Exercise>>,
    workouts: Vec<Object<Workout>>,
    sets: Vec<Object<Row>>,
    gyms: Vec<Object<Row>>,
    workout_exercises: Option<Vec<Object<Row>>>,
    #[serde(rename = "day_notes")]
    _day_notes: Option<Vec<Object<Row>>>,
}

/// What the TypeScript `parse` would count in this snapshot. Stricter than
/// `parse`: an error means "not sure", and the caller can still ask `parse`.
/// Migrations never add or drop these rows, so older versions need no rewrite.
pub fn describe(bytes: &[u8], max_expanded: usize) -> Result<Summary, CodecError> {
    let (raw, rest) = gunzip_member(bytes, max_expanded)?;
    if !rest.is_empty() {
        return Err(invalid("Data after the snapshot"));
    }
    let Object(doc) = serde_json::from_slice::<Object<Document>>(&raw).map_err(invalid)?;
    let version = doc.schema_version.unwrap_or(0);
    if version > SCHEMA_VERSION.into() {
        return Err(CodecError::TooNew(version));
    }
    // The v6 to v7 migration needs this table.
    if version < 7 && doc.workout_exercises.is_none() {
        return Err(invalid("Missing table workout_exercises"));
    }
    let count = |n: usize| u32::try_from(n).map_err(invalid);
    Ok(Summary {
        exported_at: doc.exported_at,
        workout_count: count(doc.workouts.len())?,
        set_count: count(doc.sets.len())?,
        custom_exercise_count: count(doc.exercises.iter().filter(|e| e.0.is_custom).count())?,
        gym_count: count(doc.gyms.len())?,
    })
}
