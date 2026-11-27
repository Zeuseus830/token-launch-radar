# Zeuseus830/token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Zeuseus830/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Zeuseus830/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar (model radar-2): it reads the sealed DefiLlama snapshot of 758 protocols and ranks 180 pre-token protocols by expected launch value. Each protocol's implied value is its TVL multiplied by a category multiple calibrated from the snapshot's own live-token protocols (median market-cap/TVL per category, shrunk toward the global median), a damped 7-day growth multiplier, a maturity multiplier, and a launch-likelihood estimate built from the category's tokenisation rate, the protocol's age band and its chain breadth. No protocol is ever special-cased: one function scores every row from the snapshot's fields alone. The board covers the full 40-protocol watchlist plus 140 early finds below the $50M floor, every row with a six-step farm plan, and ships with an offline dashboard: a filterable ranked board, a per-protocol detail panel with the full factor breakdown, a live-token view, the methodology in plain language, and a model sandbox whose sliders re-rank the board live.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
# writes out/board.json and out/data.js, copies dashboard/ and screenshots/ to out/, and writes out/dossier.json
# then serve out/ statically and open the dashboard (it reads data.js beside it, no network needed)
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=zeuseus830&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
