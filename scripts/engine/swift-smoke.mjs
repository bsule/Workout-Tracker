import { copyFileSync } from 'node:fs'
import { root, run } from './run.mjs'
run(process.execPath,['scripts/engine/bindings.mjs'])
// Swift executable entrypoint must be named main.swift.
copyFileSync(root+'scripts/engine/swift-smoke.swift',root+'target/bindings/swift/main.swift')
run('xcrun',['swiftc','target/bindings/swift/LiftEngineRust.swift','target/bindings/swift/main.swift','-Xcc','-fmodule-map-file=target/bindings/swift/LiftEngineFFI.modulemap','-I','target/bindings/swift','-L','target/debug','-llift_native','-Xlinker','-rpath','-Xlinker',root+'target/debug','-o','target/bindings/swift/smoke'])
run(root+'target/bindings/swift/smoke',[])
