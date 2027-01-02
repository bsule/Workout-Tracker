/** The agent safety hook (.claude/hooks/guard-bash.js). The commands below are
 * only text handed to the hook; none of them runs. */
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

const HOOK = fileURLToPath(new URL("../.claude/hooks/guard-bash.js", import.meta.url))

function blocked(command: string): boolean {
  const run = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_input: { command } }),
  })
  if (run.status !== 0 && run.status !== 2) throw new Error(String(run.stderr))
  return run.status === 2
}

it.each([
  "git push --force origin dev",
  "git push --force-with-lease",
  "git push -f origin dev",
  "git push -uf origin dev",
  "git push origin +dev",
  "git reset --hard HEAD~1",
  "rm -rf d",
  "rm -fr d",
  "rm -rfv d",
  "rm -v -rf d",
  "rm -Rf d",
  "rm --recursive --force d",
  "cd x && /bin/rm -r y",
])("blocks %s", (command) => {
  expect(blocked(command)).toBe(true)
})

it.each([
  "git push origin dev",
  "git push -u origin dev",
  "git rm -rq old",
  "rm file.txt",
  "rm -f file.txt",
  "ls -R",
  "npm run format",
])("allows %s", (command) => {
  expect(blocked(command)).toBe(false)
})
