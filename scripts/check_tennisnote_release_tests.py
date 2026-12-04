#!/usr/bin/env python3
"""Run current regression checks and replay fixed historical source contracts."""

import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]
HISTORICAL_COMMIT = "15fe59bdd21bc75a70da810f3a63a0c80853f39f"
HISTORICAL_TREE = "f6e3f569a4b5b1d483e0fcdc884af1f919c38f7c"
HISTORICAL_ONLY = {
    "production-excel-refresh.test.js",
    "production-isolation.test.js",
    "r3-basic-refresh-production.test.js",
    "r3-production-candidate.test.js",
    "r3-production-promotion.test.js",
    "r3-production-selected.test.js",
    "self-profile-a-only.test.js",
}
HISTORICAL_AND_CURRENT = {
    "admin-purchase-readback.test.js",
    "coach-future-round.test.js",
    "member-home-source.test.js",
    "member-phone-identity.test.js",
    "month-media-label.test.js",
}


def current_tests() -> None:
    paths = sorted(str(path.relative_to(ROOT)) for path in (ROOT / "tests").rglob("*.test.js")
                   if path.relative_to(ROOT / "tests").as_posix() not in HISTORICAL_ONLY)
    subprocess.run(["node", "--test", *paths], cwd=ROOT, check=True)


def git(cwd: Path, *args: str, env=None) -> str:
    return subprocess.check_output(["git", *args], cwd=cwd, env=env, text=True).strip()


def historical_tests() -> None:
    if git(ROOT, "rev-parse", f"{HISTORICAL_COMMIT}^{{tree}}") != HISTORICAL_TREE:
        raise RuntimeError("Historical 1.0.558 tree does not match the recorded release")
    objects = git(ROOT, "rev-parse", "--path-format=absolute", "--git-path", "objects")
    env = os.environ.copy()
    for key in ("GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY"):
        env.pop(key, None)
    inherited = env.get("GIT_ALTERNATE_OBJECT_DIRECTORIES")
    env["GIT_ALTERNATE_OBJECT_DIRECTORIES"] = os.pathsep.join(filter(None, (objects, inherited)))
    temp_root = Path(tempfile.gettempdir()).resolve()
    with tempfile.TemporaryDirectory(prefix="tennisnote-release-558-", dir=temp_root) as scratch:
        work = Path(scratch).resolve()
        if work.parent != temp_root:
            raise RuntimeError("Historical rehearsal directory is outside the temporary folder")
        git(work, "init", "-b", "historical-release", env=env)
        git(work, "config", "core.autocrlf", "false", env=env)
        git(work, "update-ref", "refs/heads/historical-release", HISTORICAL_COMMIT, env=env)
        git(work, "read-tree", "--reset", "-u", HISTORICAL_COMMIT, env=env)
        if git(work, "status", "--porcelain", env=env):
            raise RuntimeError("Historical rehearsal directory has unexpected changes")
        files = [f"tests/{name}" for name in sorted(HISTORICAL_ONLY | HISTORICAL_AND_CURRENT)]
        subprocess.run(["node", "--test", *files], cwd=work, env=env, check=True)
        subprocess.run(["node", "scripts/check_tennisnote_self_profile_a_only_browser.cjs"],
                       cwd=work, env=env, check=True)
        subprocess.run([sys.executable, "-B", "scripts/check_tennisnote_dev_prod_alignment.py"],
                       cwd=work, env=env, check=True)
        print(f"Historical release 1.0.558 verified at {HISTORICAL_COMMIT}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("current", "historical"))
    args = parser.parse_args()
    try:
        (current_tests if args.mode == "current" else historical_tests)()
    except (OSError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"{args.mode} release checks failed: {exc}", file=sys.stderr)
        raise SystemExit(1) from None
