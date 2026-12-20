# Match the newest available iOS runtime, preferring exact device names and then prefixes.
import json, sys
want = sys.argv[1].strip().lower()
found = []
for runtime, devices in json.load(sys.stdin)["devices"].items():
    if "iOS" not in runtime:
        continue
    version = tuple(int(n) for n in runtime.rsplit("iOS-", 1)[-1].split("-") if n.isdigit())
    for d in devices:
        name = d["name"].lower()
        if name == want or name.startswith(want):
            found.append((name == want, version, -len(name), d["udid"]))
print(sorted(found)[-1][3] if found else "")
