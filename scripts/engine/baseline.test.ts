import { test } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { emptySnapshot } from '../../packages/core/src/store/schema'
import { markHydrated } from '../../packages/core/src/store/store'
import { addSet } from '../../packages/core/src/store/mutations'
import { recomputePrsForExercise } from '../../packages/core/src/store/prs'
import { getExerciseHistoryQ } from '../../packages/core/src/store/queries'
import { serialize, parse } from '../../packages/core/src/store/blob'
import { syntheticRows } from './synthetic-snapshot.mjs'

// Desktop diagnostics only: these numbers are not phone or bridge benchmarks.
test('capture synthetic TypeScript baseline', async () => {
  const results: object[] = []
  for (const count of [1_000, 10_000, 50_000, 100_000]) {
    const snap = Object.assign(emptySnapshot('synthetic-benchmark'), syntheticRows(count))
    for (const operation of ['cloneAndHydrateIndexes', 'prExercise', 'history', 'addSet', 'serialize', 'parse'] as const) {
      const samples:number[]=[]
      const bytes = await serialize(snap)
      for (let sample = 0; sample < 6; sample++) {
        // Isolate each measurement against the same source dataset.
        markHydrated(structuredClone(snap))
        const start = performance.now()
        switch(operation) {
          case 'cloneAndHydrateIndexes': markHydrated(structuredClone(snap)); break
          case 'prExercise': recomputePrsForExercise(snap, 1); break
          case 'history': getExerciseHistoryQ(1); break
          case 'addSet': addSet(100_000, {weight:100,reps:5}); break
          case 'serialize': await serialize(snap); break
          case 'parse': await parse(bytes); break
        }
        if (sample > 0) samples.push(performance.now()-start)
      }
      results.push({sets:count, operation, samplesMs:samples, snapshotBytes:bytes.length})
    }
  }
  mkdirSync('benchmarks/local', {recursive:true})
  writeFileSync('benchmarks/local/typescript-baseline.json', JSON.stringify({node:process.version, platform:process.platform, arch:process.arch, kind:'desktop-diagnostic', results}, null, 2)+'\n')
}, 120_000)
