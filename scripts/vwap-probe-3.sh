#!/usr/bin/env bash
# Mide las pruebas (PROBES, igual que en vwap-backtest.ts) en BTC, ETH y SOL a la vez y suma la muestra de análisis.
# Uso: PROBES='[...]' scripts/vwap-probe-3.sh <dir_btc> <dir_eth> <dir_sol>
# Una regla se acepta solo si mejora el análisis de las tres juntas; SHOW_OUT=1 muestra validación (mirarla una sola vez).
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
i=0
for d in "$@"; do
  i=$((i+1))
  PROBE_ONLY=1 node --import ./test/register.mjs --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/vwap-backtest.ts "$d" "$tmp/out$i.json" > "$tmp/log$i" 2>&1 &
done
wait
python3 - "$tmp" "$i" <<'PY'
import re, sys, collections
tmp, n = sys.argv[1], int(sys.argv[2])
agg = collections.OrderedDict()
for k in range(1, n + 1):
    sym = "?"
    for line in open(f"{tmp}/log{k}"):
        m = re.match(r"(\w+): tick", line)
        if m: sym = m.group(1)
        if line.startswith("  AMD"): print(f"{sym:8} {line.rstrip()}")
        m = re.match(r"(\S+)\s+dentro n=(\d+) E=(-?[\d.]+)R", line)
        if not m: continue
        key, cnt, e = m.group(1), int(m.group(2)), float(m.group(3))
        print(f"{sym:8} {line.rstrip()}")
        a = agg.setdefault(key, {"n": 0, "r": 0.0, "y": collections.Counter(), "on": 0, "or": 0.0, "tr": 0.0, "tn": 0})
        a["n"] += cnt; a["r"] += cnt * e
        for y, yr in re.findall(r"(20\d\d) \d+/(-?[\d.]+)R", line): a["y"][y] += float(yr)
        m2 = re.search(r"FUERA n=(\d+) E=(-?[\d.]+)R", line)
        if m2: a["on"] += int(m2.group(1)); a["or"] += int(m2.group(1)) * float(m2.group(2))
print("\nTres juntas (análisis):")
for key, a in agg.items():
    yrs = " ".join(f"{y} {v:+.1f}R" for y, v in sorted(a["y"].items()))
    out = f" | FUERA n={a['on']} E={a['or']/a['on']:.3f}R" if a["on"] else ""
    print(f"{key:14} n={a['n']} E={a['r']/max(a['n'],1):.3f}R | {yrs}{out}")
PY
rm -rf "$tmp"
