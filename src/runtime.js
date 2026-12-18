import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { ensureFile } from "./download.js";
import { modelPath, dataRoot, ensureDataDirs } from "./paths.js";
import { modelUrl } from "./models.js";

const execFileAsync = promisify(execFile);

const FALLBACK_ENGINE = {
  tag: "b13435",
  file: "llama-b13435-bin-win-cpu-x64.zip",
  url: "https://github.com/ggml-org/llama.cpp/releases/download/b13435/llama-b13435-bin-win-cpu-x64.zip",
};

export function engineExe() {
  return findExe(path.join(dataRoot(), "engine"));
}

export async function ensureEngine(options = {}) {
  if (process.platform !== "win32") {
    throw new Error("This build installs the Windows CPU runtime for llama.cpp.");
  }
  ensureDataDirs();
  const existing = engineExe();
  if (existing) return existing;
  const asset = await resolveEngineAsset();
  const zip = path.join(dataRoot(), "cache", asset.file);
  await ensureFile(asset.url, zip, 0, options);
  const dest = path.join(dataRoot(), "engine");
  fs.mkdirSync(dest, { recursive: true });
  await execFileAsync("tar", ["-xf", zip, "-C", dest]);
  fs.writeFileSync(path.join(dest, "VERSION"), asset.tag);
  const exe = engineExe();
  if (!exe) throw new Error("llama-server.exe was not in the runtime archive.");
  fs.rmSync(zip, { force: true });
  return exe;
}

export async function ensureModel(model, options = {}) {
  ensureDataDirs();
  return ensureFile(modelUrl(model), modelPath(model), model.bytes, options);
}

export function modelInstalled(model) {
  const file = modelPath(model);
  return fs.existsSync(file) && fs.statSync(file).size === model.bytes;
}

async function resolveEngineAsset() {
  try {
    const response = await fetch("https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=12", {
      headers: {
        "User-Agent": "ujaancode/0.1",
        Accept: "application/vnd.github+json",
      },
    });
    if (!response.ok) return FALLBACK_ENGINE;
    const releases = await response.json();
    for (const release of releases) {
      const asset = (release.assets || []).find((item) => /^llama-b\d+-bin-win-cpu-x64\.zip$/.test(item.name));
      if (asset) {
        return { tag: release.tag_name, file: asset.name, url: asset.browser_download_url };
      }
    }
  } catch {
    return FALLBACK_ENGINE;
  }
  return FALLBACK_ENGINE;
}

function findExe(dir) {
  if (!fs.existsSync(dir)) return null;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.name.toLowerCase() === "llama-server.exe") return full;
    }
  }
  return null;
}
