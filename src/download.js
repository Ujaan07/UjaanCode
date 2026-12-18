import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { Transform } from "node:stream";

export class Cancelled extends Error {
  constructor() {
    super("cancelled");
    this.name = "Cancelled";
  }
}

export function downloadFile(url, dest, options = {}, redirects = 0) {
  const { onProgress, signal, expectedBytes } = options;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Cancelled());
      return;
    }
    const tmp = `${dest}.part`;
    const have = fs.existsSync(tmp) ? fs.statSync(tmp).size : 0;
    const headers = { "User-Agent": "ujaancode/0.1", Accept: "*/*" };
    if (have > 0) headers.Range = `bytes=${have}-`;

    const req = https.get(url, { headers, signal }, (res) => {
      const code = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
        res.resume();
        if (redirects > 6) {
          reject(new Error("too many redirects"));
          return;
        }
        const next = new URL(res.headers.location, url).href;
        downloadFile(next, dest, options, redirects + 1).then(resolve, reject);
        return;
      }

      if (code === 416) {
        res.resume();
        if (expectedBytes && have === expectedBytes) {
          fs.renameSync(tmp, dest);
          resolve(dest);
          return;
        }
        fs.rmSync(tmp, { force: true });
        downloadFile(url, dest, { ...options }, redirects + 1).then(resolve, reject);
        return;
      }

      if (code !== 200 && code !== 206) {
        res.resume();
        reject(new Error(`download failed (${code}) for ${path.basename(dest)}`));
        return;
      }

      const append = code === 206;
      if (!append && have > 0) fs.rmSync(tmp, { force: true });
      const length = Number(res.headers["content-length"]) || 0;
      const total = append ? have + length : length || expectedBytes || 0;
      let received = append ? have : 0;
      const started = Date.now();
      const base = received;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const file = fs.createWriteStream(tmp, { flags: append ? "a" : "w" });
      const counter = new Transform({
        transform(chunk, _encoding, callback) {
          received += chunk.length;
          const seconds = Math.max(0.001, (Date.now() - started) / 1000);
          onProgress?.({
            received,
            total,
            label: path.basename(dest),
            bps: (received - base) / seconds,
          });
          callback(null, chunk);
        },
      });

      const fail = (error) => {
        file.destroy();
        if (signal?.aborted) reject(new Cancelled());
        else reject(error);
      };

      res.on("error", fail);
      counter.on("error", fail);
      file.on("error", fail);
      file.on("finish", () => {
        const size = fs.existsSync(tmp) ? fs.statSync(tmp).size : 0;
        if (expectedBytes && size !== expectedBytes) {
          reject(new Error(`download interrupted (${size} of ${expectedBytes} bytes). Run pull again to resume.`));
          return;
        }
        fs.renameSync(tmp, dest);
        resolve(dest);
      });
      res.pipe(counter).pipe(file);
    });

    req.on("error", (error) => {
      if (signal?.aborted) reject(new Cancelled());
      else reject(error);
    });
  });
}

export async function ensureFile(url, dest, expectedBytes, options = {}) {
  if (fs.existsSync(dest) && (!expectedBytes || fs.statSync(dest).size === expectedBytes)) {
    options.onProgress?.({
      received: expectedBytes || fs.statSync(dest).size,
      total: expectedBytes || fs.statSync(dest).size,
      label: path.basename(dest),
      bps: 0,
    });
    return dest;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  return downloadFile(url, dest, { ...options, expectedBytes });
}
