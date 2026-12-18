// ANSI styling for the repo scripts (create/setup/deploy). Zero dependencies;
// colors drop automatically when stdout is not a TTY or NO_COLOR is set.

const noColor = process.env.NO_COLOR != null && process.env.NO_COLOR !== "";
const enabled = !noColor && Boolean(process.stdout.isTTY);

const wrap = (open, close) => (text) => (enabled ? `${open}${text}${close}` : `${text}`);

export const bold = wrap("\x1b[1m", "\x1b[22m");
export const dim = wrap("\x1b[2m", "\x1b[22m");
export const green = wrap("\x1b[32m", "\x1b[39m");
export const yellow = wrap("\x1b[33m", "\x1b[39m");
export const red = wrap("\x1b[31m", "\x1b[39m");
export const cyan = wrap("\x1b[36m", "\x1b[39m");

/** Preflight-style pass/fail lines. */
export const ok = (text) => green(`✔ ${text}`);
export const bad = (text) => red(`✖ ${text}`);

/** A section title, e.g. `title("provisioned")`. */
export const title = (text) => bold(cyan(text));
