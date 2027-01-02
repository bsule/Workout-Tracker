import {run} from './run.mjs'
const platform=process.env.EAS_BUILD_PLATFORM
if(!['ios','android'].includes(platform))throw Error('EAS_BUILD_PLATFORM must be ios or android')
run(process.execPath,['scripts/engine/ensure-toolchain.mjs',platform])
run(process.execPath,['scripts/engine/prepare-native.mjs',platform])
