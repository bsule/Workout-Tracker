import { copyFileSync } from 'node:fs'
import { root, run } from './run.mjs'
// Xcode's compiler on a Mac; on Linux, where CI runs this, swiftc is on the PATH.
const swiftc = process.platform === 'darwin' ? ['xcrun','swiftc'] : ['swiftc']
run(process.execPath,['scripts/engine/bindings.mjs'])
// Swift executable entrypoint must be named main.swift.
copyFileSync(root+'scripts/engine/swift-smoke.swift',root+'target/bindings/swift/main.swift')
run(swiftc[0],[...swiftc.slice(1),'target/bindings/swift/LiftEngineRust.swift','target/bindings/swift/main.swift','-Xcc','-fmodule-map-file=target/bindings/swift/LiftEngineFFI.modulemap','-I','target/bindings/swift','-L','target/debug','-llift_native','-Xlinker','-rpath','-Xlinker',root+'target/debug','-o','target/bindings/swift/smoke'])
run(root+'target/bindings/swift/smoke',[])
