export const RESET = "\x1b[0m";
export const BOLD = "\x1b[1m";

export function fg(r, g, b) {
  return `\x1b[38;2;${r};${g};${b}m`;
}

export function bg(r, g, b) {
  return `\x1b[48;2;${r};${g};${b}m`;
}

export const theme = {
  bg: bg(22, 6, 10),
  band: bg(164, 18, 40),
  bandFg: fg(255, 246, 246),
  sub: bg(36, 10, 16),
  input: bg(52, 12, 18),
  paper: fg(255, 236, 236),
  dim: fg(176, 128, 134),
  red: fg(255, 78, 96),
  deep: fg(196, 48, 72),
  gold: fg(255, 186, 140),
  selectFg: fg(255, 246, 246),
};

export function visibleLength(text) {
  return String(text).replace(/\x1b\[[0-9;]*m/g, "").length;
}

export function fit(text, width) {
  const value = String(text);
  if (width <= 0) return "";
  if (value.length <= width) return value;
  if (width === 1) return value.slice(0, 1);
  return `${value.slice(0, width - 1)}…`;
}

export function paint(text, width, background, color, extra = "") {
  const clipped = fit(String(text), width);
  const spaces = " ".repeat(Math.max(0, width - clipped.length));
  return background + color + extra + clipped + spaces + RESET;
}
