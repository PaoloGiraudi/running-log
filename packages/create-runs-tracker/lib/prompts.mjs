// Zero-dependency interactive prompts for the installer: colored intro,
// arrow-key single select, validated text, and yes/no. Falls back to a
// numbered menu when stdin is not a TTY (CI, agents, piped runs).

import readline from "node:readline";
import { createInterface } from "node:readline/promises";
import { bold, cyan, dim, green, red } from "./ansi.mjs";

const stdin = process.stdin;
const stdout = process.stdout;
const interactive = Boolean(stdin.isTTY && stdout.isTTY);

if (interactive) readline.emitKeypressEvents(stdin);

export function intro(title, subtitle = "") {
  console.log();
  console.log(`${cyan("◆")} ${bold(title)}`);
  if (subtitle) console.log(dim(`  ${subtitle}`));
  console.log();
}

function questionLine(message, suffix = "") {
  return `${cyan("?")} ${message}${suffix ? dim(` ${suffix}`) : ""} `;
}

export async function text({
  message,
  initial = "",
  placeholder = "",
  validate = () => true,
  optional = false,
}) {
  const suffix = initial ? `[${initial}]` : placeholder ? `(${placeholder})` : "";
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    for (;;) {
      const raw = (await rl.question(questionLine(message, suffix))).trim();
      const value = raw || initial;
      if (!value) {
        if (optional) return "";
        console.log(red("  This one is required."));
        continue;
      }
      const verdict = validate(value);
      if (verdict === true) return value;
      console.log(red(`  ${typeof verdict === "string" ? verdict : "Invalid value."}`));
    }
  } finally {
    rl.close();
  }
}

export async function select({ message, options, initial = 0 }) {
  if (options.length === 0) throw new Error("select() needs at least one option");

  if (!interactive) {
    console.log(`${cyan("?")} ${message}`);
    options.forEach((option, index) => {
      console.log(`  ${index + 1}. ${option.label}${option.hint ? dim(` — ${option.hint}`) : ""}`);
    });
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      for (;;) {
        const raw = (await rl.question(`  Choose [${initial + 1}]: `)).trim();
        if (!raw) return options[initial].value;
        const index = Number(raw) - 1;
        if (Number.isInteger(index) && options[index]) return options[index].value;
        const byValue = options.find((option) => String(option.value) === raw);
        if (byValue) return byValue.value;
        console.log(red("  Pick a number from the list."));
      }
    } finally {
      rl.close();
    }
  }

  return new Promise((resolve) => {
    let index = initial;
    let rendered = 0;
    const wasRaw = stdin.isRaw;

    const clear = () => {
      for (let i = 0; i < rendered; i++) stdout.write("\x1b[1A\x1b[2K");
    };

    const render = () => {
      clear();
      const lines = [`${cyan("?")} ${bold(message)}`];
      options.forEach((option, i) => {
        const active = i === index;
        const marker = active ? cyan("❯") : " ";
        const bullet = active ? green("●") : dim("○");
        const label = active ? bold(option.label) : option.label;
        const hint = option.hint ? dim(`  ${option.hint}`) : "";
        lines.push(`${marker} ${bullet} ${label}${hint}`);
      });
      lines.push(dim("  ↑/↓ move · enter select"));
      for (const line of lines) stdout.write(`\x1b[2K${line}\n`);
      rendered = lines.length;
    };

    const cleanup = () => {
      stdin.removeListener("keypress", onKey);
      if (stdin.setRawMode) stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
    };

    const onKey = (_str, key = {}) => {
      if (key.ctrl && key.name === "c") {
        cleanup();
        stdout.write("\n");
        process.exit(130);
      }
      if (key.name === "up") {
        index = (index - 1 + options.length) % options.length;
        render();
      } else if (key.name === "down") {
        index = (index + 1) % options.length;
        render();
      } else if (key.name === "return" || key.name === "enter") {
        const selected = options[index];
        cleanup();
        clear();
        stdout.write(`${green("✔")} ${message} ${dim(selected.label)}\n`);
        resolve(selected.value);
      }
    };

    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("keypress", onKey);
    render();
  });
}

export async function confirm({ message, initial = true }) {
  return (
    (await select({
      message,
      initial: initial ? 0 : 1,
      options: [
        { value: true, label: "Yes" },
        { value: false, label: "No" },
      ],
    })) === true
  );
}
