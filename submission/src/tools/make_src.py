"""Copy the service code into submission/src/ (re-run after every code change).

Skips secrets (.env* except .env.example), runtime data and caches.
Usage: python tools/make_src.py
"""
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DST = os.path.join(ROOT, "submission", "src")
INCLUDE = ["run.py", "app", "tools", "README.md", ".env.example"]
SKIP = shutil.ignore_patterns("__pycache__", "*.pyc", ".env", ".env.local", "data", "data_test")
REQUIREMENTS = '# Standard library only. Windows has no system tz database, so zoneinfo needs tzdata.\n' \
               'tzdata==2026.6; sys_platform == "win32"\n'


def main():
    if os.path.isdir(DST):
        shutil.rmtree(DST)
    os.makedirs(DST)
    for name in INCLUDE:
        src = os.path.join(ROOT, name)
        if os.path.isdir(src):
            shutil.copytree(src, os.path.join(DST, name), ignore=SKIP)
        else:
            shutil.copy2(src, os.path.join(DST, name))
    with open(os.path.join(DST, "requirements.txt"), "w", encoding="utf-8") as f:
        f.write(REQUIREMENTS)
    leaked = [os.path.join(d, n) for d, _, files in os.walk(DST) for n in files
              if n.startswith(".env") and n != ".env.example"]
    if leaked:
        raise SystemExit("secret file copied, remove it: %s" % leaked)
    for d, _, files in os.walk(DST):
        for n in sorted(files):
            print(os.path.relpath(os.path.join(d, n), DST))


if __name__ == "__main__":
    main()
