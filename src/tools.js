import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".ujaancode", "__pycache__", ".next"]);

export function resolveSafe(root, input = ".") {
  const base = path.resolve(root);
  const target = path.resolve(base, input || ".");
  const relative = path.relative(base, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("path escapes the workspace");
  }
  return target;
}

export async function runTool(name, args, ctx) {
  const input = args && typeof args === "object" ? args : {};
  try {
    switch (name) {
      case "list_dir":
        return ok(listDir(ctx.root, input.path), "list");
      case "read_file":
        return readFile(ctx.root, input);
      case "search":
        return ok(search(ctx.root, input), "search");
      case "edit_file":
        return editFile(ctx.root, input);
      case "write_file":
        return writeFile(ctx.root, input);
      case "run_command":
        return runCommand(ctx, input);
      default:
        return fail(`unknown tool ${name}`);
    }
  } catch (error) {
    return fail(error.message || String(error));
  }
}

function ok(text, title) {
  return { ok: true, display: clip(text, 1200), modelText: clip(text, 7000), slate: { title, body: clip(text, 2500) } };
}

function fail(message) {
  return { ok: false, display: message, modelText: `error: ${message}`, slate: { title: "error", body: message } };
}

function listDir(root, inputPath) {
  const dir = resolveSafe(root, inputPath || ".");
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error("directory not found");
  }
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const lines = entries
    .filter((entry) => !SKIP_DIRS.has(entry.name))
    .slice(0, 200)
    .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
    .sort();
  const label = path.relative(root, dir) || ".";
  return `${label}\n${lines.join("\n")}`;
}

function readFile(root, input) {
  const file = resolveSafe(root, required(input.path, "path"));
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error("file not found");
  const stat = fs.statSync(file);
  if (stat.size > 1024 * 1024) throw new Error("file is larger than 1 MB");
  const raw = fs.readFileSync(file, "utf8");
  const lines = raw.split(/\r?\n/);
  const start = Math.max(1, Number(input.start) || 1);
  const end = Math.min(lines.length, Number(input.end) || start + 219);
  const span = lines.slice(start - 1, Math.min(end, start + 239));
  const numbered = span.map((line, index) => `${String(start + index).padStart(4, " ")}  ${line}`).join("\n");
  const title = path.relative(root, file);
  const body = `${title}  ${start}-${start + span.length - 1}\n${numbered}`;
  return { ok: true, display: clip(body, 1600), modelText: clip(body, 7000), slate: { title, body: clip(numbered, 2500) } };
}

function search(root, input) {
  const query = required(input.query, "query").toLowerCase();
  const start = resolveSafe(root, input.path || ".");
  const hits = [];
  const stack = [start];
  let seen = 0;
  while (stack.length && hits.length < 30 && seen < 4000) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (hits.length >= 30) break;
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!entry.isFile()) continue;
      seen += 1;
      let stat;
      try {
        stat = fs.statSync(full);
      } catch {
        continue;
      }
      if (stat.size > 512 * 1024) continue;
      let text;
      try {
        text = fs.readFileSync(full, "utf8");
      } catch {
        continue;
      }
      if (text.includes("\u0000")) continue;
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].toLowerCase().includes(query)) {
          hits.push(`${path.relative(root, full)}:${i + 1}: ${lines[i].trim().slice(0, 180)}`);
          if (hits.length >= 30) break;
        }
      }
    }
  }
  if (!hits.length) return "no matches";
  return hits.join("\n");
}

function editFile(root, input) {
  const file = resolveSafe(root, required(input.path, "path"));
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error("file not found");
  const oldText = String(input.old ?? "");
  const newText = String(input.new ?? "");
  if (!oldText) throw new Error("old text is empty");
  const original = fs.readFileSync(file, "utf8");
  let needle = oldText;
  if (!original.includes(needle) && original.includes(needle.replace(/\n/g, "\r\n"))) {
    needle = needle.replace(/\n/g, "\r\n");
  }
  const count = original.split(needle).length - 1;
  if (count === 0) throw new Error("old text was not found");
  if (count > 1) throw new Error("old text matched more than once");
  const replacement = original.includes("\r\n") ? newText.replace(/\n/g, "\r\n") : newText;
  fs.writeFileSync(file, original.replace(needle, replacement));
  const diff = inlineDiff(needle, replacement);
  const title = path.relative(root, file);
  return {
    ok: true,
    display: `edited ${title}`,
    modelText: `edited ${title}`,
    slate: { title, body: diff },
  };
}

function writeFile(root, input) {
  const file = resolveSafe(root, required(input.path, "path"));
  const content = String(input.content ?? "");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  const title = path.relative(root, file);
  const body = content.split(/\r?\n/).slice(0, 40).map((line) => `+ ${line}`).join("\n");
  return { ok: true, display: `wrote ${title}`, modelText: `wrote ${title}`, slate: { title, body } };
}

async function runCommand(ctx, input) {
  const command = required(input.command, "command").trim();
  if (command.length > 500) throw new Error("command is too long");
  const allowed = await ctx.confirm(command);
  if (!allowed) return fail("the user denied this command");
  const output = await execCommand(command, ctx.root);
  return ok(output || "(no output)", command);
}

function execCommand(command, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn("cmd.exe", ["/d", "/s", "/c", command], { cwd, windowsHide: true });
    let output = "";
    const take = (chunk) => {
      output += chunk.toString("utf8");
      if (output.length > 20000) output = output.slice(-20000);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    const timer = setTimeout(() => {
      spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true });
      reject(new Error("command timed out"));
    }, 45000);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(`${output.trim()}\nexit ${code}`);
    });
  });
}

function inlineDiff(oldText, newText) {
  const removed = oldText.split(/\r?\n/).slice(0, 24).map((line) => `- ${line}`);
  const added = newText.split(/\r?\n/).slice(0, 24).map((line) => `+ ${line}`);
  return [...removed, ...added].join("\n");
}

function required(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} is required`);
  return value;
}

function clip(text, max) {
  const value = String(text);
  if (value.length <= max) return value;
  return `${value.slice(0, max)}\n…`;
}
