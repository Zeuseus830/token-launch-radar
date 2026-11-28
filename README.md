# Zeuseus830/token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Zeuseus830/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Zeuseus830/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar (model radar-3): it reads the sealed DefiLlama snapshot of 758 protocols and ranks 180 pre-token protocols by expected launch value. Every row carries two numbers — what its token would be worth if it launched, priced by its own category's live-token peers (median market-cap/TVL per category, shrunk toward the global median by peer count and, new in radar-3, by how widely those peers disagree), and the expected value the board ranks by: that launch value, after a damped 7-day growth multiplier and a maturity multiplier, discounted by a launch likelihood built from the category's tokenisation rate, the protocol's age band and its chain breadth. Every row also carries a confidence grade for the evidence behind its price, because a value priced from forty peers and a value priced from one are different claims. No protocol is ever special-cased: one function scores every row from the snapshot's fields alone. The board covers the full 40-protocol watchlist plus 140 early finds below the $50M floor, every row with a seven-step farm plan ending in its category's characteristic watch-out, and ships with an offline dashboard: a top-five spotlight, a filterable ranked board with a three-way compare tray, a per-protocol detail panel with a value bridge, category standing and sensitivities, a live-token view, a one-minute methodology summary with a worked example, and a model sandbox whose sliders re-rank the board live.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
# writes out/board.json and out/data.js, copies dashboard/ and screenshots/ to out/, and writes out/dossier.json
# then serve out/ statically and open the dashboard (it reads data.js beside it, no network needed)
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=zeuseus830&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
