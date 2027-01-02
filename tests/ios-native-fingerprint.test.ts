import {afterEach,expect,it} from 'vitest'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,renameSync,symlinkSync,unlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {iosNativeFingerprint} from '../scripts/ci/ios-native-fingerprint.mjs'

const roots:string[]=[]
afterEach(()=>roots.splice(0).forEach(root=>rmSync(root,{recursive:true,force:true})))
it('allows UI edits but rebuilds for native, unknown, codegen, dependency and build inputs',()=>{
  const root=mkdtempSync(join(tmpdir(),'lift-ios-native-'));roots.push(root)
  const git=(...args:string[])=>execFileSync('git',args,{cwd:root,encoding:'utf8'})
  git('init','--quiet')
  const put=(path:string,value='original')=>{mkdirSync(dirname(join(root,path)),{recursive:true});writeFileSync(join(root,path),value)}
  const native=['crates/engine/src/lib.rs','Cargo.lock','rust-toolchain.toml','mobile/modules/rest-timer/ios/Timer.swift','mobile/modules/lift-engine/index.ts','mobile/targets/timer/Widget.swift','mobile/app.json','mobile/package.json','package-lock.json','mobile/metro.config.js','scripts/engine/prepare-native.mjs','.github/workflows/build-ios-unsigned.yml','mobile/assets/icon.png','mobile/src/specs/Engine.ts','mobile/src/NativeEngine.ts','mobile/src/TimerNativeComponent.ts','unknown.config']
  const bundle=['mobile/src/components/CategoryChips.tsx','packages/core/src/format.ts','packages/engine-client/src/hooks.ts','mobile/App.tsx','mobile/index.ts','README.md','docs/development.md']
  for(const path of [...native,...bundle])put(path)
  // A shared Swift file: the worktree and the commit must hash it alike.
  symlinkSync('../rest-timer/Widget.swift',join(root,'mobile/targets/timer/Linked.swift'))
  git('add','.')
  const settings={configuration:'Release',toolchain:'macOS-arm64-Xcode26.6'}
  const fingerprint=()=>iosNativeFingerprint(root,settings)
  const original=fingerprint()
  for(const path of bundle){put(path,'changed');expect(fingerprint(),path).toBe(original);put(path)}
  for(const path of native){put(path,'changed');expect(fingerprint(),path).not.toBe(original);put(path)}
  expect(iosNativeFingerprint(root,{...settings,configuration:'Debug'})).not.toBe(original)
  expect(iosNativeFingerprint(root,{...settings,toolchain:'Xcode27'})).not.toBe(original)
  put('mobile/new-plugin.js');expect(fingerprint).toThrow('Untracked native/build inputs')
  git('add','.');expect(fingerprint()).not.toBe(original)
  renameSync(join(root,'mobile/new-plugin.js'),join(root,'mobile/renamed-plugin.js'))
  git('add','-A');const renamed=fingerprint();expect(renamed).not.toBe(original)
  unlinkSync(join(root,'mobile/renamed-plugin.js'));git('add','-A');expect(fingerprint()).toBe(original)
  // Commit identity is independent of source changes in JS-only paths.
  git('-c','user.name=Test','-c','user.email=test@example.com','commit','-qm','fixture')
  expect(iosNativeFingerprint(root,settings,'HEAD')).toBe(original)
  put(bundle[0],'new UI');git('add','.');git('-c','user.name=Test','-c','user.email=test@example.com','commit','-qm','UI')
  expect(iosNativeFingerprint(root,settings,'HEAD')).toBe(iosNativeFingerprint(root,settings,'HEAD^'))
})
