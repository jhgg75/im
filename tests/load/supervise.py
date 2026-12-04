"""Run and monitor only the explicitly marked, resource-capped disposable IM instance."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
import urllib.request
from urllib.parse import urlsplit

TEST_CONTAINERS = {"imapp-load-api", "imapp-load-runner"}


def command(args, timeout=90, check=True):
    result = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    if check and result.returncode:
        raise RuntimeError("Command failed: " + args[0] + " " + args[1] + "\n" + result.stdout[-2000:] + result.stderr[-2000:])
    return result


def inspect(names):
    if not names:
        return []
    result = command(["docker", "inspect", *names], check=False)
    return json.loads(result.stdout or "[]")


def available_memory():
    for line in Path("/proc/meminfo").read_text().splitlines():
        if line.startswith("MemAvailable:"):
            return int(line.split()[1]) * 1024
    raise RuntimeError("Host available memory unavailable")


def health(origin):
    started = time.monotonic()
    request = urllib.request.Request("http://127.0.0.1:8080/api/desktop-updates/windows-x64/latest", headers={"Host": urlsplit(origin).netloc})
    with urllib.request.urlopen(request, timeout=2) as response:
        result = json.load(response)
        if response.status != 200 or not result.get("success"):
            raise RuntimeError("Production read health failed")
    return round((time.monotonic() - started) * 1000, 1)


def main(args):
    root = args.root.resolve()
    marker = root / "state" / "marker.json"
    if not marker.is_file() or json.loads(marker.read_text()).get("kind") != "imapp-disposable-load-test":
        raise ValueError("Refusing an unmarked environment")
    os.chdir(root)
    compose = ["docker", "compose", "--env-file", ".env", "-p", "imapp-load", "-f", "compose.yml"]
    production = [name for name in command(["docker", "ps", "--format", "{{.Names}}"]).stdout.splitlines() if name not in TEST_CONTAINERS]
    baseline = {item["Name"].lstrip("/"): item["RestartCount"] for item in inspect(production)}
    baseline_health = max(health(args.production_origin) for _ in range(3))
    start = time.monotonic()
    samples, abort, completed = [], None, False
    state = root / "state"
    reports = {}
    host = {"cpus": os.cpu_count(), "memoryKiB": next(int(line.split()[1]) for line in Path('/proc/meminfo').read_text().splitlines() if line.startswith('MemTotal:')),
            "diskAvailableMiB": round(shutil.disk_usage(root).free / 1048576)}
    image = next(line.split('=', 1)[1] for line in (root / '.env').read_text().splitlines() if line.startswith('IM_LOAD_API_IMAGE='))
    host['apiImage'] = image
    host['apiImageId'] = command(['docker', 'image', 'inspect', image, '--format', '{{.Id}}']).stdout.strip()
    def save():
        (state / "supervision.json").write_text(json.dumps({
            "completed": completed, "abortReason": abort, "elapsedSeconds": round(time.monotonic() - start),
            "apiLimits": {"cpus": 1.5, "memoryMiB": 768}, "clientLimits": {"cpus": .75, "memoryMiB": 768},
            "minimumHostAvailableMiB": args.reserve_mib, "baselineProductionHealthMs": baseline_health,
            "host": host, "suite": args.suite,
            "minimumObservedAvailableMiB": min([row["availableMiB"] for row in samples] or [available_memory() / 1048576]),
            "samples": samples}, indent=2), encoding="utf-8")
        export = {"reports": reports, "supervision": json.loads((state / 'supervision.json').read_text())}
        (state / 'summary.json').write_text(json.dumps(export, indent=2), encoding='utf-8')
        public_export = root.parent / (root.name + '-export.json')
        public_export.write_text(json.dumps(export, indent=2), encoding='utf-8')
        os.chmod(public_export, 0o644)
        try:
            progress = json.loads((state / 'progress.json').read_text())
        except (OSError, ValueError):
            progress = None
        compact = {"completed": completed, "abortReason": abort, "elapsedSeconds": round(time.monotonic() - start),
                   "scenario": samples[-1]['scenario'] if samples else 'preparing', "progress": progress,
                   "confirmed": {name: report.get('largestConfirmedCohort', 0) for name, report in reports.items()},
                   "resource": samples[-1] if samples else None}
        (state / 'live-summary.json').write_text(json.dumps(compact, indent=2), encoding='utf-8')
    def stop_tests():
        # Container names are fixed constants; never stop the production Compose project.
        command(["docker", "stop", "-t", "5", *sorted(TEST_CONTAINERS)], timeout=30, check=False)
    def run_benchmark(name, extra):
        nonlocal abort
        failures = 0
        with (state / (name + ".log")).open("w", encoding="utf-8") as output:
            process = subprocess.Popen([*compose, "run", "--rm", "-T", "--name", "imapp-load-runner", "runner", "benchmark.py", *extra], stdout=output, stderr=subprocess.STDOUT)
            try:
                while process.poll() is None:
                    free_mib = available_memory() / 1048576
                    sample = {"elapsedSeconds": round(time.monotonic() - start), "scenario": name, "availableMiB": round(free_mib)}
                    reason = None
                    if free_mib < args.reserve_mib:
                        reason = "Host memory reserve reached"
                    if shutil.disk_usage(root).free < 2 * 1024 ** 3:
                        reason = "Host disk reserve reached"
                    try:
                        latency = health(args.production_origin)
                        sample["productionHealthMs"] = latency
                        failures = failures + 1 if latency > max(2000, baseline_health * 10) else 0
                    except Exception:
                        failures += 1
                        sample["productionHealthFailed"] = True
                    if failures >= 3:
                        reason = "Production health degraded for three consecutive samples"
                    for item in inspect(production):
                        name_key = item["Name"].lstrip("/")
                        if not item["State"]["Running"] or item["RestartCount"] > baseline[name_key]:
                            reason = "An existing production container stopped or restarted"
                    for item in inspect(["imapp-load-api"]):
                        if item["State"].get("OOMKilled") or not item["State"]["Running"]:
                            reason = "Disposable API stopped or exhausted its memory limit"
                    stats = command(["docker", "stats", "--no-stream", "--format", "{{json .}}", *sorted(TEST_CONTAINERS)], timeout=10, check=False)
                    sample["testContainers"] = [json.loads(line) for line in stats.stdout.splitlines() if line.startswith('{')]
                    diagnostics = command(['docker', 'exec', 'imapp-load-api', 'sh', '-c', 'cat /sys/fs/cgroup/cpu.stat; cat /sys/fs/cgroup/memory.events'], timeout=5, check=False)
                    sample['apiCgroup'] = {line.split()[0]: int(line.split()[1]) for line in diagnostics.stdout.splitlines() if len(line.split()) == 2 and line.split()[1].isdigit()}
                    sample['databaseMiB'] = round(sum(file.stat().st_size for file in (root / 'data').glob('IMDatabase.db*')) / 1048576, 2)
                    samples.append(sample)
                    if time.monotonic() - start > args.max_seconds:
                        reason = "Bounded test deadline reached"
                    save()
                    if reason:
                        abort = reason; save(); stop_tests(); break
                    time.sleep(5)
                code = process.wait(timeout=30)
                if abort:
                    raise RuntimeError(abort)
                if code:
                    raise RuntimeError(name + " runner failed; see its isolated log")
                report = json.loads((state / 'report.json').read_text())
                (state / (name + '-report.json')).write_text(json.dumps(report, indent=2), encoding='utf-8')
                logs = command(['docker', 'logs', '--tail', '10000', 'imapp-load-api'], timeout=10, check=False)
                text = logs.stdout + logs.stderr
                report['recentLogOccurrences'] = {pattern: text.lower().count(pattern) for pattern in ['database is locked', 'unique constraint failed', 'sqliteexception', 'outofmemoryexception']}
                reports[name] = report
                save()
            finally:
                if process.poll() is None:
                    stop_tests()
                    process.wait(timeout=30)
    try:
        if os.geteuid() != 0:
            raise RuntimeError("Run the test supervisor with sudo so private bind mounts can match the unprivileged-capability container user")
        image = next(line.split('=', 1)[1] for line in (root / '.env').read_text().splitlines() if line.startswith('IM_LOAD_API_IMAGE='))
        image_user = command(['docker', 'image', 'inspect', image, '--format', '{{.Config.User}}']).stdout.strip()
        if image_user not in ['', '0', '0:0', 'root', 'root:root']:
            raise RuntimeError("Align the disposable bind-mount owner with the reviewed API image user before testing")
        for name in ['state', 'data', 'logs', 'uploads']:
            folder = root / name
            for item in [folder, *folder.rglob('*')]:
                if item.is_symlink():
                    raise RuntimeError("Disposable private directories must not contain symbolic links")
                os.chown(item, 0, 0)
        if available_memory() < (args.reserve_mib + 1024) * 1048576:
            raise RuntimeError("Insufficient free memory for the bounded test plus production reserve")
        command([*compose, "config", "--quiet"])
        command([*compose, "build", "runner"], timeout=600)
        command([*compose, "up", "-d", "api"])
        probe = "import urllib.request; urllib.request.urlopen('http://api:8080/api/desktop-updates/windows-x64/latest',timeout=2).read()"
        for attempt in range(25):
            if command([*compose, "run", "--rm", "-T", "runner", "-c", probe], timeout=30, check=False).returncode == 0:
                break
            time.sleep(2)
        else:
            raise RuntimeError("Disposable API did not become ready")
        command([*compose, "run", "--rm", "-T", "runner", "seed.py", "bootstrap"])
        command([*compose, "stop", "api"])
        command([*compose, "run", "--rm", "-T", "runner", "seed.py", "seed", "10000"], timeout=180)
        command([*compose, "up", "-d", "api"])
        time.sleep(8)
        run_benchmark("smoke", ["--stages", "20", "--seconds", "10", "--final-seconds", "10", "--confirm-seconds", "15", "--group-share", ".5"])
        smoke = json.loads((state / "report.json").read_text())
        (state / "smoke-report.json").write_text(json.dumps(smoke, indent=2), encoding="utf-8")
        if not smoke["stages"] or not all(row["stable"] for row in smoke["stages"]):
            raise RuntimeError("The short protocol/delivery smoke failed; refusing capacity load")
        if args.suite == 'extended':
            run_benchmark('high-frequency', ['--stages', '10,20,40,80,160,320,640,1000,2500,5000,10000', '--active-ratio', '1', '--send-interval', '1', '--seconds', '45', '--confirm-seconds', '300', '--final-seconds', '300', '--refine', '--resolution', '2'])
            run_benchmark('group-fanout', ['--stages', '4,8,12,20,40,80,160,320,1000,2500,5000,10000', '--active-ratio', '1', '--send-interval', '1', '--workload-share', '1', '--seconds', '45', '--confirm-seconds', '180', '--final-seconds', '180', '--refine', '--resolution', '2', '--skip-mixed'])
            run_benchmark('light-chat', ['--stages', '100,500,750,1000,1500,2500,5000,10000', '--seconds', '45', '--confirm-seconds', '180', '--final-seconds', '180', '--refine', '--resolution', '100', '--refine-steps', '2'])
            run_benchmark('online-idle', ['--stages', '500,1000,2500,5000,7500,10000', '--idle', '--seconds', '30', '--confirm-seconds', '300', '--final-seconds', '300', '--refine', '--resolution', '100', '--skip-mixed'])
        else:
            run_benchmark("capacity", [])
        completed = True
        print("Completed capped isolated capacity test; report saved under state/", flush=True)
    except Exception as failure:
        abort = abort or str(failure)
        print("Stopped: " + abort, flush=True)
    finally:
        stop_tests(); save()
    return 0 if completed else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--production-origin", required=True, help="Existing approved IM origin; used only as the Host header for loopback health checks")
    parser.add_argument("--reserve-mib", type=int, default=512)
    parser.add_argument("--max-seconds", type=int, default=2400)
    parser.add_argument('--suite', choices=['standard', 'extended'], default='standard')
    options = parser.parse_args()
    origin = urlsplit(options.production_origin)
    if origin.scheme != 'http' or not origin.netloc or origin.username or origin.password or origin.path not in ['', '/']:
        raise ValueError("An existing HTTP trial origin without credentials or paths is required")
    if options.reserve_mib < 512 or not 120 <= options.max_seconds <= 3000:
        raise ValueError("Invalid host reserve or bounded duration")
    raise SystemExit(main(options))
