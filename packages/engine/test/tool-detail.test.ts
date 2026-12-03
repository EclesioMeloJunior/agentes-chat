import { expect, test } from "bun:test";
import { toolDetail } from "../src/tool-detail";

const label = (command: string) => toolDetail("permission_prompt", { tool_name: "Bash", input: { command } });

test("a command's label is what it runs, never the wrappers and shells around it", () => {
  expect(label('timeout 30 bash -c "cd /w && npm test -- --watch=false"')).toBe("npm test");
  expect(label("timeout -s KILL 30s bash -lc 'python3 scripts/report.py'")).toBe("python3 scripts/report.py");
  expect(label("sudo -u app bash -c 'systemctl restart web'")).toBe("systemctl restart web");
  expect(label('bash -c "gh issue list --limit 5 | jq ."')).toBe("gh issue list");
  expect(label("timeout 30 bash <<'EOF'\naws s3 ls --recursive\nEOF")).toBe("aws s3 ls");
  expect(label("nice -n 5 git push origin main")).toBe("git push origin");
  // An option takes a value only for the wrapper it belongs to: `sudo -n` is non-interactive, `nice -n` a count.
  expect(label("sudo -n apt-get install -y jq")).toBe("apt-get install");
  expect(label("sudo -k ls /root")).toBe("ls /root");
  expect(label("exec -a worker node app.js")).toBe("node app.js");
  // A shell it can't see into says nothing (the line reads "ran a command"), never "timeout 30 bash".
  expect(label("timeout 30 bash")).toBeUndefined();
  expect(label("bash -s")).toBeUndefined();
  // A script file is the shell's work.
  expect(label("bash deploy.sh")).toBe("bash deploy.sh");
  // Another program's -c is its own option, not a script.
  expect(label("psql postgres://user:pass@host:5432/db -c 'select 1'")).toBe("psql postgres://***@host:5432/db");
});
