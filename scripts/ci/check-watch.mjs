// Compiles the Apple Watch app and its watch face widget, so a Swift error
// fails here instead of at the next Xcode build. Needs macOS with Xcode, but no
// npm install, Expo prebuild, signing or simulator. It does not link, sign or
// run anything. Usage: node scripts/ci/check-watch.mjs
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const targets = fileURLToPath(new URL('../../mobile/targets/', import.meta.url))
const out = mkdtempSync(join(tmpdir(), 'lift-watch-'))
let failed = false

try {
  for (const [folder, module, flags] of [
    ['watch', 'LiftWatch', []],
    ['watch-widget', 'LiftWatchWidget', ['-application-extension']],
  ]) {
    const dir = join(targets, folder)
    const files = readdirSync(dir, { recursive: true }).filter((file) => file.endsWith('.swift')).sort()
    const config = readFileSync(join(dir, 'expo-target.config.js'), 'utf8')
    const version = /deploymentTarget: "([\d.]+)"/.exec(config)?.[1]
    if (!files.length || !version) throw new Error(`${folder}: no Swift files or no deploymentTarget`)
    console.log(`${module}: ${files.length} files, watchOS ${version}`)
    // A full compile, not -typecheck, which misses errors such as a missing
    // return. arm64_32 is the older watches' chip, where Int is 32 bits.
    // Swift 5 mode is what @bacons/apple-targets sets in the Xcode project.
    const result = spawnSync('xcrun', [
      '--sdk', 'watchos', 'swiftc', '-c', '-wmo', '-parse-as-library',
      '-swift-version', '5', '-target', `arm64_32-apple-watchos${version}`,
      '-module-name', module, ...flags, '-o', join(out, `${module}.o`),
      ...files.map((file) => join(dir, file)),
    ], { stdio: 'inherit' })
    if (result.error) throw result.error
    if (result.status !== 0) failed = true
  }
} finally {
  rmSync(out, { recursive: true, force: true })
}
if (failed) process.exit(1)
console.log('Watch targets compile.')
