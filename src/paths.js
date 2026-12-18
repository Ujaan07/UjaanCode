import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

export function dataRoot() {
  return path.join(os.homedir(), ".ujaancode");
}

export function ensureDataDirs() {
  for (const dir of ["engine", "models", "sessions", "logs", "cache"]) {
    fs.mkdirSync(path.join(dataRoot(), dir), { recursive: true });
  }
}

export function modelPath(model) {
  return path.join(dataRoot(), "models", model.file);
}

export function configPath() {
  return path.join(dataRoot(), "config.json");
}

export function sessionPath(cwd) {
  const hash = crypto.createHash("sha1").update(path.resolve(cwd)).digest("hex").slice(0, 12);
  return path.join(dataRoot(), "sessions", `${hash}.json`);
}

export function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), "utf8"));
  } catch {
    return {};
  }
}

export function saveConfig(config) {
  ensureDataDirs();
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2));
}
