// PreToolUse(Bash) guard. Reads the tool call on stdin; exit 2 to BLOCK with a message.
let input = "";
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", () => {
  const { tool_input } = JSON.parse(input || "{}");
  const cmd = (tool_input && tool_input.command) || "";
  const danger = [
    /\brm\s+-rf?\b/,             // rm -rf
    /\bgit\s+push\b.*--force\b/, // force push
    /\bgit\s+reset\s+--hard\b/,  // hard reset
    /:\(\)\s*\{.*\}\s*;:/        // fork bomb
  ];
  if (danger.some((re) => re.test(cmd)) || cmd.split(/[;&|\n()`]+/).some(isDangerous)) {
    console.error(`Blocked by guard-bash: "${cmd}". Confirm with the user first.`);
    process.exit(2); // non-zero → blocks the command
  }
  process.exit(0);
});

// One simple command, with the flags in any order or grouping: rm -fr,
// rm -v -Rf, git push -f, git push origin +dev.
function isDangerous(part) {
  const words = part.trim().split(/\s+/);
  const short = (args, letters) => args.some((w) => /^-[a-zA-Z]+$/.test(w) && letters.test(w));
  const rm = words.findIndex((w) => /^(.*\/)?rm$/.test(w));
  if (rm >= 0 && words[rm - 1] !== "git") {
    const args = words.slice(rm + 1);
    if (args.includes("--recursive") || short(args, /[rR]/)) return true;
  }
  const git = words.indexOf("git");
  const push = words.indexOf("push", git + 1);
  if (git >= 0 && push > 0) {
    const args = words.slice(push + 1);
    if (args.some((w) => w.startsWith("--force") || w.startsWith("+")) || short(args, /f/)) return true;
  }
  return false;
}
