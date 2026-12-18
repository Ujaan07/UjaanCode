const SEQUENCES = [
  ["\x1b[200~", "paste-start"],
  ["\x1b[201~", "paste-end"],
  ["\x1b[A", "up"],
  ["\x1b[B", "down"],
  ["\x1b[C", "right"],
  ["\x1b[D", "left"],
  ["\x1b[H", "home"],
  ["\x1b[F", "end"],
  ["\x1b[1~", "home"],
  ["\x1b[4~", "end"],
  ["\x1b[5~", "pgup"],
  ["\x1b[6~", "pgdn"],
  ["\x1b[3~", "delete"],
  ["\x1bOH", "home"],
  ["\x1bOF", "end"],
];

export function parseKeyBuffer(buffer, pasting = false) {
  const keys = [];
  let index = 0;
  let paste = pasting;
  while (index < buffer.length) {
    const char = buffer[index];
    if (!paste && char === "\x03") {
      keys.push({ kind: "ctrlc" });
      index += 1;
      continue;
    }
    if (!paste && (char === "\r" || char === "\n")) {
      keys.push({ kind: "submit" });
      index += 1;
      if (char === "\r" && buffer[index] === "\n") index += 1;
      continue;
    }
    if (!paste && (char === "\x7f" || char === "\b")) {
      keys.push({ kind: "backspace" });
      index += 1;
      continue;
    }
    if (!paste && char === "\t") {
      keys.push({ kind: "tab" });
      index += 1;
      continue;
    }
    if (!paste && char === "\x15") {
      keys.push({ kind: "clear" });
      index += 1;
      continue;
    }
    if (!paste && char === "\x17") {
      keys.push({ kind: "word" });
      index += 1;
      continue;
    }
    if (!paste && char === "\x1b") {
      const rest = buffer.slice(index);
      const match = SEQUENCES.find(([sequence]) => rest.startsWith(sequence));
      if (match) {
        if (match[1] === "paste-start") paste = true;
        else if (match[1] === "paste-end") paste = false;
        else keys.push({ kind: match[1] });
        index += match[0].length;
        continue;
      }
      const pending = SEQUENCES.some(([sequence]) => sequence.startsWith(rest) && sequence !== rest);
      if (pending) break;
      keys.push({ kind: "escape" });
      index += 1;
      continue;
    }
    keys.push({ kind: "char", ch: char });
    index += 1;
  }
  return { keys, rest: buffer.slice(index), pasting: paste };
}

export class KeyQueue {
  constructor(input) {
    this.buffer = "";
    this.pasting = false;
    this.keys = [];
    this.waiters = [];
    this.timer = null;
    input.setEncoding("utf8");
    input.on("data", (chunk) => this.feed(chunk));
  }

  feed(chunk) {
    this.buffer += chunk;
    this.drain(false);
    if (this.buffer) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.drain(true), 40);
    }
  }

  drain(force) {
    const parsed = parseKeyBuffer(this.buffer, this.pasting);
    this.pasting = parsed.pasting;
    this.buffer = parsed.rest;
    if (force && this.buffer) {
      for (const char of this.buffer) this.push({ kind: "char", ch: char });
      this.buffer = "";
    }
    for (const key of parsed.keys) this.push(key);
  }

  push(key) {
    const waiter = this.waiters.shift();
    if (waiter) waiter(key);
    else this.keys.push(key);
  }

  next() {
    if (this.keys.length) return Promise.resolve(this.keys.shift());
    return new Promise((resolve) => this.waiters.push(resolve));
  }
}
