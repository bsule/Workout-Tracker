import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {appendFileSync,readFileSync,readlinkSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

// Fail closed: everything is native unless explicitly known to be bundle-only
// or repository documentation. In particular modules/, targets/, assets/,
// manifests, lockfiles, Rust, codegen specs and build scripts remain inputs.
export function isBundleOnly(path) {
  if (/^docs\//.test(path)) return true
  if (['README.md','AGENTS.md','CLAUDE.md'].includes(path) || /^scripts\/.*\/README\.md$/.test(path)) return true
  if (/(^|\/)specs?\//i.test(path)) return false
  if (/(^|\/)(Native[^/]*|[^/]*NativeComponent)\.[cm]?[jt]sx?$/.test(path)) return false
  return /^(mobile\/src\/|packages\/(core|engine-client)\/src\/).+\.[jt]sx?$/.test(path) ||
    /^(mobile\/(App\.tsx|index\.ts))$/.test(path)
}

export function iosNativeFingerprint(root, settings, revision) {
  const git = (...args) => execFileSync('git', args, {cwd:root,encoding:'utf8'})
  const hash = createHash('sha256').update('lift-ios-native-v1\0').update(JSON.stringify(settings))
  const entries = revision
    ? git('ls-tree','-r','-z',revision).split('\0').filter(Boolean).map(entry => {
      const [meta,path] = entry.split('\t'); const [mode,type,oid] = meta.split(' ')
      if (type !== 'blob') throw Error(`Unsupported git entry: ${path}`)
      return {path,mode,oid}
    })
    : git('ls-files','--stage','-z').split('\0').filter(Boolean).map(entry => {
      const [meta,path] = entry.split('\t'); const [mode,,stage] = meta.split(' ')
      if(stage !== '0') throw Error(`Unmerged input: ${path}`)
      // Git stores a link (mode 120000) as the path it points to.
      const contents = mode === '120000' ? Buffer.from(readlinkSync(`${root}/${path}`)) : readFileSync(`${root}/${path}`)
      const oid = createHash('sha1').update(`blob ${contents.length}\0`).update(contents).digest('hex')
      return {path,mode,oid}
    })
  for (const {path,mode,oid} of entries.sort((a,b)=>a.path.localeCompare(b.path))) {
    if (!isBundleOnly(path)) hash.update(`\0${path}\0${mode}\0${oid}`)
  }
  // CI uses a clean checkout. Refuse local native reuse with unknown files.
  if (!revision) {
    const unknown = git('ls-files','--others','--exclude-standard','-z').split('\0').filter(Boolean)
    if(unknown.some(path=>!isBundleOnly(path))) throw Error('Untracked native/build inputs; stage them or do a full build')
  }
  return hash.digest('hex')
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const settings = {configuration:process.env.BUILD_CONFIGURATION,toolchain:process.env.BUILD_TOOLCHAIN}
  if(Object.values(settings).some(value=>!value)) throw Error('Missing build settings')
  const fingerprint = iosNativeFingerprint(process.cwd(),settings)
  console.log(`Native fingerprint: ${fingerprint}`)
  if(process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT,`fingerprint=${fingerprint}\n`)
}
