#!/usr/bin/env python3
"""cdk_version.py — the weekly upgrade moves aws-cdk-lib (cdkVersion) to the newest release.

  cdk_version.py update [--file build/cdk-version.json]

`cdkVersion` pins aws-cdk-lib (the devDependency, and the peerDependency's floor), so projen's
upgrade never moves it, and its bug and security fixes never arrived. This step reads the newest
2.x release published at least YARN_NPM_MINIMAL_AGE_GATE minutes ago (the age gate the upgrade's
own installs use; 4320 = 3 days by default), records it in the --file .projenrc.ts reads
cdkVersion from, and runs `npx projen` and `yarn install` so package.json and yarn.lock follow.
The upgrade PR's build is the test: it doesn't merge unless the library still builds.

Exit 0 (or already current) | 20 failed. Last stdout line `RESULT code=<n> step=cdk-version`.
"""
import argparse
import datetime
import json
import os
import re
import subprocess
import sys

DEFAULT_FILE = os.path.join("build", "cdk-version.json")
PACKAGE = "aws-cdk-lib"
RELEASE = re.compile(r"^2\.(\d+)\.(\d+)$")
TIMEOUT = 300


class Fail(Exception):
    pass


def say(msg):
    print(msg, file=sys.stderr, flush=True)


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=TIMEOUT)
    if r.returncode != 0:
        raise Fail(f"{' '.join(cmd[:4])} failed: {(r.stderr or r.stdout).strip()[-400:]}")
    return r.stdout


def key(v):
    return tuple(int(x) for x in RELEASE.match(v).groups())


def newest(times, now, gate_minutes):
    """The newest 2.x release (no prerelease) published at least `gate_minutes` before `now`."""
    cutoff = now - datetime.timedelta(minutes=gate_minutes)
    ok = [v for v, t in times.items() if RELEASE.match(v)
          and datetime.datetime.fromisoformat(t.replace("Z", "+00:00")) <= cutoff]
    return max(ok, key=key) if ok else None


def update(path, now=None, info=None):
    now = now or datetime.datetime.now(datetime.timezone.utc)
    gate = int(os.environ.get("YARN_NPM_MINIMAL_AGE_GATE") or 4320)
    times = info if info is not None else json.loads(run(["yarn", "npm", "info", PACKAGE, "--fields", "time", "--json"]))["time"]
    current = json.load(open(path))[PACKAGE]
    target = newest(times, now, gate)
    if not target or key(target) <= key(current):
        say(f"✓  {PACKAGE} {current} is current (newest past the {gate}-minute age gate: {target}).")
        return False
    with open(path, "w") as f:
        json.dump({PACKAGE: target}, f, indent=2)
        f.write("\n")
    say(f"→  {PACKAGE} {current} → {target}")
    return True


def main(argv=None):
    p = argparse.ArgumentParser(prog="cdk_version.py", description="Move cdkVersion to the newest aws-cdk-lib release.")
    p.add_argument("command", choices=["update"])
    p.add_argument("--file", default=DEFAULT_FILE)
    a = p.parse_args(argv)
    try:
        if update(a.file):
            run(["npx", "projen"])
            run(["yarn", "install", "--no-immutable"])
        code = 0
    except (Fail, subprocess.TimeoutExpired, OSError, ValueError, KeyError) as e:
        say(f"❌ {e}")
        code = 20
    print(f"RESULT code={code} step=cdk-version")
    return code


if __name__ == "__main__":
    sys.exit(main())
