// The made-up training history both TypeScript benchmarks measure. Changing it
// makes new results incomparable with docs/benchmarks.md.
export function syntheticRows(count) {
  const exercises = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `Synthetic ${i}`, category: 'chest', kind: 'weight_reps', is_custom: true }))
  const workouts = [], workout_exercises = [], sets = []
  for (let i = 0; i < count / 10; i++) {
    const date = new Date(Date.UTC(2000, 0, i + 1)).toISOString().slice(0, 10)
    const created_at = date + 'T08:00:00.000Z'
    workouts.push({ id: 100 + i, date, status: 'done', started_at: null, finished_at: null, gym: '', notes: '', created_at })
    workout_exercises.push({ id: 100_000 + i, workout_id: 100 + i, exercise_id: i % 10 + 1, order: 0, note: '' })
    for (let j = 0; j < 10; j++) sets.push({ id: 1_000_000 + i * 10 + j, workout_exercise_id: 100_000 + i, weight: 40 + i % 80, reps: 5 + j, distance_m: null, distance_unit_display: '', time_seconds: null, is_planned: false, is_pr: false, was_pr: false, is_position_pr: false, was_position_pr: false, note: '', order: j, created_at })
  }
  return { exercises, workouts, workout_exercises, sets }
}
