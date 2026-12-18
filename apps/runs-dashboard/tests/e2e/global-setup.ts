// Refuse to run E2E against anything but the in-memory fixtures. The form
// actions write runs the same way in dev as in production; without mock mode
// they would mutate the local D1 database.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export default function globalSetup(): void {
  const path = fileURLToPath(new URL("../../.dev.vars", import.meta.url));
  let text = "";
  try {
    text = readFileSync(path, "utf8");
  } catch {
    text = "";
  }

  const problems: string[] = [];
  if (!/^\s*MOCK_DATA\s*=\s*1\s*$/m.test(text)) problems.push("MOCK_DATA=1");
  if (!/^\s*ACCESS_TEAM_DOMAIN\s*=\s*$/m.test(text)) problems.push("ACCESS_TEAM_DOMAIN= (empty)");
  if (!/^\s*ACCESS_AUD\s*=\s*$/m.test(text)) problems.push("ACCESS_AUD= (empty)");

  if (problems.length > 0) {
    throw new Error(
      [
        `E2E needs apps/runs-dashboard/.dev.vars to contain: ${problems.join(", ")}.`,
        "Without mock mode the tests would write to the local D1 database;",
        "without the empty Access values dev still demands a JWT. See AGENTS.md.",
      ].join("\n"),
    );
  }
}
