# Reading Bank Confirmed Remediation Log

- **Baseline backup**: `_artifact_reviews/bank-pre-fix-*/` (`readingBank.json` + `wordRoots.json`)
- **Fix script**: `scripts/fix-reading-bank-confirmed.mjs`
- **Audit runner**: `scripts/audit-reading-bank.mjs` (`docs/qa/reading-bank-audit.json` & `docs/qa/READING_BANK_AUDIT.md`)
- **Machine-readable stats**: `docs/qa/reading-bank-fix-stats.json`

## Before vs After Audit Counts

| Metric | Before | After | Delta |
| --- | ---: | ---: | ---: |
| Total issues | 8,042 | 7,726 | -316 |
| Severity: `high` | 18 | **0** | -18 |
| Severity: `medium` | 3,961 | 3,753 | -208 |
| Severity: `low` | 4,063 | 3,973 | -90 |
| Status: `confirmed` | 1,868 | 1,552 | -316 |
| Status: `needs-review` | 6,174 | **6,174** | **0 (untouched)** |
| `totalEntries` / `totalRoots` / `awlCount` | 7,452 / 611 / 570 | 7,452 / 611 / 570 | unchanged |

### By Rule (Changed Rules Only)

| Rule | Total | Confirmed | High | Notes |
| --- | --- | --- | --- | --- |
| `ipa-format-suspect` | 62 → 9 | 59 → 6 | 18 → 0 | Normalized 18 legacy ECDICT phonetics (`ә→ə`, `'→ˈ`, `:→ː`, `^→ɡ`, `,/.→ˌ`); split 18 dual-IPA fields into `ipa` + `ipaVariants`/`ipaUsVariants`; kept 6 UK linking-`(r)` notations intact (`drummer`, `flyover`, `per`, `quiver`, `transfer`, `weather`). |
| `integrity` | 273 → 214 | 273 → 214 | 0 → 0 | Medium dropped `59 → 0`: cleaned 115 `zh`/`senses[].z` inflection leaks (including `caves` mixed `cafe` clause, `respondents` `<律>→[律]`, `repeated`/`shared` trailing notes). 214 low missing-example entries kept untouched (no fabricated sentences). |
| `root-coincidence-suspect` | 761 → 575 | 190 → 4 | 0 → 0 | Stripped 72 `\r/\n`, inserted spaces in 97 glued root prefix tokens, trimmed 27 mid-word 220-char truncations back to the last complete word + `…`. 4 already-boundary-truncated notes (`-age`, `-ation`, `com-`, `sub-`) left honestly noted. |
| `source-zh-conflict` | 1,798 → 1,780 | 62 → 44 | 0 → 0 | Deduplicated 265 repeated clauses in top-level `zh` (preserving separator spacing) and removed 19 truly redundant empty/same-POS duplicate senses. Kept 44 genuine multi-POS same-gloss pairs (`v.` vs `n.`) intact. |
| `heteronym-single-ipa` | 87 → 87 | 0 → 0 | 0 → 0 | Updated `bankAudit.js` to recognize structured `ipaVariants`/`ipaUsVariants` after splitting dual-IPA strings. |

## Explicitly Left Untouched (No Guessing / No Fabrication)

- **`needs-review` (6,174 records)**: NOT batch-modified. Requires targeted linguistic/dictionary review.
- **`ipa-accent-unlabeled-us` (1,261 records)**: UI already renders explicit `US` badge via `ipaDisplay()`. Raw `ipa` strings preserved.
- **`example-duplicate` (23 records) & missing examples (214 records)**: Not replaced with synthetic sentences.
- **Legacy encoding spot-check needed**: `flyover` (`'flaiәjvә(r)` → `ˈflaiəʊvə(r)`) and `wollongong` (`'wjlәn^ɔŋ, -^ɔ:ŋ` → `ˈwʊlənɡɔŋ`, variants `["ˈwʊlənɡɔŋ", "-ɡɔːŋ"]`) should be double-checked manually against an authoritative dictionary when convenient.

## Round 4 High-Value Remediation (`scripts/fix-reading-bank-high-value.mjs`)

- Backup before Round 4 edits: `_artifact_reviews/bank-pre-fix4-*/`
- Audit rules/thresholds: **unchanged**. `needs-review` (`6,174`): **0 touched**.
- Fixed all **7 high-value `example-duplicate`** entries (replaced 6 sentences across `assessed`, `water`, `raw`, `index`, `dinosaur`, `skeleton`; kept `assess`, `essential`, `export`, `flip`, `museum` natural sentences). Global `example-duplicate`: `23 → 12`.
- Added natural IELTS-register examples (+ Chinese translation) for all **17 high-value missing-example** entries (15 AWL: `administrate`, `append`, `automate`, `consequent`, `convene`, `eventual`, `implicate`, `incorporate`, `invoke`, `maximise`, `minimise`, `predominant`, `qualitative`, `suspend`, `underlie`; plus `abortion`, `killer`). Global `integrity`: `214 → 197`.
- Post-audit check: `hvDupLeft = []`, `hvMissingLeft = []`, `newMissingHwCount = 0`, `newExLenCount = 0`, `totalIssues = 7,698` (`confirmed = 1,524`, `needs-review = 6,174`, `high = 0`, `medium = 3,742`, `low = 3,956`).
