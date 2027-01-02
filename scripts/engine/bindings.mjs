import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { root, run } from './run.mjs'
const cargo = process.env.CARGO ?? 'cargo'
const languages = process.argv.slice(2)
if (!languages.length) languages.push('swift', 'kotlin')
if (languages.some(language => !['swift', 'kotlin'].includes(language))) throw Error('Expected swift and/or kotlin')
run(cargo, ['build', '-p', 'lift-native', '--features', 'bindgen', '--locked'])
const lib = process.platform === 'darwin' ? 'liblift_native.dylib' : 'liblift_native.so'
for (const language of languages) {
  const output = join(root, 'target/bindings', language)
  mkdirSync(output, {recursive:true})
  run(cargo, ['run', '-p', 'lift-native', '--features', 'bindgen', '--bin', 'lift-bindgen', '--locked', '--', 'generate', '--library', join(root,'target/debug',lib), '--language',language,'--config',join(root,'crates/lift-native/uniffi.toml'),'--out-dir',output])
}
