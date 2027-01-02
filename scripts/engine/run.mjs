import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
export const root=fileURLToPath(new URL('../../',import.meta.url))
// Runs a command from the repo root and exits with its status if it fails.
export function run(command,args,env={}){
  const r=spawnSync(command,args,{cwd:root,stdio:'inherit',env:{...process.env,...env}})
  if(r.error)throw r.error
  if(r.status!==0)process.exit(r.status??1)
}
