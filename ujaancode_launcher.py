"""Windows launcher for Codex with a private local Qwen provider."""
import argparse
import ctypes
import hashlib
import json
import os
from pathlib import Path
import platform
import secrets
import socket
import subprocess
import sys
import time
import urllib.request
import zipfile
from contextlib import contextmanager

ROOT = Path.home() / ".ujaancode"
SIZES = {"1.5b": ("q8_0", 1894532160), "3b": ("q5_k_m", 2438740416),
         "7b": ("q4_k_m", 4683073536)}
CODEX = Path(os.getenv("LOCALAPPDATA", str(ROOT))) / "Programs/OpenAI/Codex/bin/codex.exe"


def request(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={
        "User-Agent": "UjaanCode/0.2"}), timeout=30)


def metadata(url):
    with request(url) as response:
        return json.load(response)


def download(url, dest, digest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    partial = dest.with_name(dest.name + ".partial")
    print(f"Downloading {dest.name}", flush=True)
    subprocess.run(["curl.exe", "-fLSs", "--retry", "3", "--speed-limit", "1024",
                    "--speed-time", "60", "-C", "-", "-o", str(partial), url], check=True)
    hasher = hashlib.sha256()
    with partial.open("rb") as data:
        for chunk in iter(lambda: data.read(4194304), b""):
            hasher.update(chunk)
    if hasher.hexdigest() != digest:
        partial.unlink()
        raise RuntimeError(f"Checksum mismatch for {dest.name}. Retry the download.")
    partial.replace(dest)


def install_asset(repo, filename, folder, executable):
    release = metadata(f"https://api.github.com/repos/{repo}/releases/latest")
    name = filename.format(tag=release["tag_name"])
    asset = next((a for a in release["assets"] if a["name"] == name), None)
    if not asset or not (asset.get("digest") or "").startswith("sha256:"):
        raise RuntimeError(f"No verified {name} in {repo} release")
    archive = ROOT / "cache" / name
    download(asset["browser_download_url"], archive, asset["digest"][7:])
    with zipfile.ZipFile(archive) as bundle:
        bundle.extractall(folder)
    archive.unlink()
    result = next(folder.rglob(executable), None)
    if not result:
        raise RuntimeError(f"Missing {executable} in {name}")
    return result


def binaries(install=False):
    codex = CODEX if CODEX.is_file() else ROOT / "client/codex.exe"
    engine = next((ROOT / "engine").rglob("llama-server.exe"), None)
    if install and not codex.is_file():
        for tool in ("codex-command-runner", "codex-windows-sandbox-setup", "codex"):
            exe = tool + "-x86_64-pc-windows-msvc.exe"
            binary = install_asset("openai/codex", exe + ".zip", codex.parent, exe)
            binary.replace(codex.parent / (tool + ".exe"))
    if install and not engine:
        engine = install_asset("ggml-org/llama.cpp", "llama-{tag}-bin-win-cpu-x64.zip",
                               ROOT / "engine", "llama-server.exe")
    return codex, engine


def weights(size):
    quant, _ = SIZES[size]
    return ROOT / "models" / f"qwen2.5-coder-{size}-instruct-{quant}.gguf"


def shards():
    return [weights("7b").with_suffix("").with_name(weights("7b").stem + f"-{i:05}-of-00002.gguf")
            for i in (1, 2)]


def split_ready():
    return all(f.is_file() and f.stat().st_size == n
               for f, n in zip(shards(), (3993201376, 689872288)))


def installed(size):
    if size == "7b" and split_ready():
        return True
    file = weights(size)
    return file.is_file() and file.stat().st_size == SIZES[size][1]


def pull(size):
    if not installed(size):
        repo = f"Qwen/Qwen2.5-Coder-{size.upper()}-Instruct-GGUF"
        file = weights(size)
        files = metadata(f"https://huggingface.co/api/models/{repo}/tree/main")
        item = next((f for f in files if f["path"] == file.name), None)
        if not item or item["size"] != SIZES[size][1]:
            raise RuntimeError(f"Missing or changed model {file.name}")
        download(f"https://huggingface.co/{repo}/resolve/main/{file.name}?download=true",
                 file, item["lfs"]["oid"])
    return shards()[0] if size == "7b" and split_ready() else weights(size)


def server_job(proc):
    """Close the model server even if the terminal kills Python abruptly."""
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = ctypes.c_void_p
    job = ctypes.c_void_p(kernel.CreateJobObjectW(None, None))
    if not job:
        raise ctypes.WinError(ctypes.get_last_error())
    # JOBOBJECT_EXTENDED_LIMIT_INFORMATION on Win64, LimitFlags at byte 16.
    limits = ctypes.create_string_buffer(144)
    ctypes.c_uint32.from_buffer(limits, 16).value = 0x2000  # KILL_ON_JOB_CLOSE
    if not (kernel.SetInformationJobObject(job, 9, limits, len(limits))
            and kernel.AssignProcessToJobObject(job, ctypes.c_void_p(int(proc._handle)))):
        error = ctypes.get_last_error()
        kernel.CloseHandle(job)
        raise ctypes.WinError(error)
    return job


@contextmanager
def serve(engine, model):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    key = secrets.token_hex(32)
    log = ROOT / "logs" / f"server-{os.getpid()}.log"
    log.parent.mkdir(exist_ok=True)
    with log.open("wb") as output:
        proc = subprocess.Popen([engine, "-m", model, "-c", "16384", "-t",
            str(max(1, min(8, (os.cpu_count() or 2)//2))), "-ngl", "0", "-np", "1",
            "--host", "127.0.0.1", "--port", str(port), "--jinja"],
            env=dict(os.environ, LLAMA_API_KEY=key), stdout=output, stderr=output,
            stdin=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
        job = None
        try:
            job = server_job(proc)
            for _ in range(360):
                if proc.poll() is not None:
                    raise RuntimeError(f"Model startup failed. See {log}")
                try:
                    with urllib.request.urlopen(url + "/health", timeout=1) as response:
                        if json.load(response).get("status") == "ok":
                            break
                except OSError:
                    pass
                time.sleep(.5)
            else:
                raise RuntimeError(f"Model startup timed out. See {log}")
            yield url, key
        finally:
            if job:
                ctypes.windll.kernel32.CloseHandle(job)
            if proc.poll() is None:
                proc.terminate()
            proc.wait()


def main():
    parser = argparse.ArgumentParser(prog="UjaanCode", description="Local Qwen coding assistant",
        epilog='Examples: UjaanCode models | UjaanCode pull 7b | UjaanCode --model 3b exec "Explain this project"')
    parser.add_argument("--version", action="version", version="UjaanCode 0.2.0")
    parser.add_argument("--model", "-m", choices=SIZES)
    parser.add_argument("args", nargs=argparse.REMAINDER, help="doctor, models, pull SIZE, exec, resume, or a prompt")
    options = parser.parse_args()
    args = options.args
    if sys.platform != "win32" or platform.machine().lower() not in ("amd64", "x86_64"):
        parser.error("Requires Windows x64")
    size = options.model or next((s for s in ("3b", "1.5b", "7b") if installed(s)), "3b")
    if args in (["models"], ["doctor"]):
        if args == ["doctor"]:
            client, engine = binaries()
            print("Python", sys.executable, "\nCodex", client if client.exists() else "pending",
                  "\nRuntime", engine or "pending", "\nData", ROOT)
        for s, (quant, length) in SIZES.items():
            print("*" if s == size else " ", s, quant, f"{length/1e9:.2f} GB",
                  "installed" if installed(s) else "available")
        return
    if args[:1] == ["pull"]:
        if len(args) != 2 or args[1] not in SIZES:
            parser.error("Use pull 1.5b, pull 3b or pull 7b")
        print(pull(args[1]))
        return
    home = ROOT / "codex"
    home.mkdir(parents=True, exist_ok=True)
    if len(args) == 1 and Path(args[0]).is_dir() and args[0] not in ("resume", "exec"):
        os.chdir(args.pop())
    print(f"UjaanCode  /  Qwen2.5 Coder {size.upper()}  /  local CPU", flush=True)
    client, engine = binaries(True)
    model = pull(size)
    with serve(engine, model) as (url, key):
        settings = {
            "model_provider": "ujaan", "model_context_window": 16384,
            "model_auto_compact_token_limit": 12000, "web_search": "disabled",
            "model_providers.ujaan.name": "UjaanCode",
            "model_providers.ujaan.base_url": url + "/v1",
            "model_providers.ujaan.wire_api": "responses",
            "model_providers.ujaan.env_key": "UJAAN_LOCAL_KEY",
            "developer_instructions": 'You are UjaanCode. For file tasks use PowerShell via exec_command. Return each function call in XML tags exactly like <tool_call>\n{"name":"exec_command","arguments":{"cmd":"Get-Location"}}\n</tool_call> without markdown or code fences. Wait for the tool result before answering.'
        }
        flags = [arg for k, v in settings.items() for arg in ("-c", k + "=" + json.dumps(v))]
        env = dict(os.environ, CODEX_HOME=str(home), UJAAN_LOCAL_KEY=key)
        return subprocess.call([client, "-m", "qwen2.5-coder-" + size, *flags, *args], env=env)


if __name__ == "__main__":
    sys.exit(main())
