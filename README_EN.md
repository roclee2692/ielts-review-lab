# IELTS Review Lab

[简体中文](README.md) · [English](README_EN.md) · [Deutsch](README_DE.md)

IELTS Review Lab helps you review practice you have already done: find why an answer was wrong and decide what to practise next. It ships with practice examples, not official IELTS or Cambridge papers. Bring only material you have permission to use.

- **Reading and Listening:** Rules compare your answers with your answer key. Optional model feedback locates evidence, explains paraphrases and suggests error causes. The app checks that each quotation matches a span of your input after normalization; that is not a factual check of the entire explanation.
- **Deliberate practice:** Review mistakes by cause, revisit due items and practise spelling. Browser recurrence is calculated from retained review summaries; regular saves keep 100 total across modules, not a lifetime history.
- **Writing and Speaking:** Follow staged practice with optional feedback.

## Web app

Use Node 22 (22.13 or later within the 22 series) and install the locked dependencies.

```bash
npm ci
npm run dev
```

Open <http://localhost:5173/ielts>.

- Paste the passage or transcript and questions when available. Enter the key and your answers in the same box, for example `1 FALSE NG` or `2 two weeks | two week`. Save a set for reuse; when retaking it, enter only the new answers.
- **Full-set practice:** Sets uses the latest review for each numbered passage or part. It can mix first attempts and retakes, so the combined result may not represent a single timed sitting. Use a consistent, distinct source label for each sitting: `Demo Test A Run 1 Passage 1` through `Passage 3`, then `Run 2` for the next sitting; use `Part 1` through `Part 4` for listening. To reuse saved material, load it, edit the source and untick the save-to-library box if you do not want a second copy. You can also export the original Markdown snapshot before a same-label retake. Reading uses the Academic conversion. A complete set with 37–40 recorded questions uses the actual number correct without scaling to 40; this is not an official score.
- When comparing passages with the reading-method trend view, record both figures explicitly: missed answer sentences on the first pass and unproductive rereads. Blank entries count as zero, and early and recent windows can overlap with short histories.
- The full Writing mock's approximate combined counter includes the separators. Count the two response bodies separately, excluding labels: [IELTS Academic requires](https://ielts.org/take-a-test/test-types/ielts-academic-test/ielts-academic-format-writing) at least 150 words for Task 1 and 250 for Task 2.
- Without an API key, use rule-based checking and clearly labelled mock feedback. For real feedback, configure a compatible provider and check the material in the request preview. Provider access, costs and browser compatibility vary.

## Local MCP engine

The direct MCP entry point needs Node but no npm install. Node 22 is recommended.

```bash
node mcp/server.js
```

Register the same command with an MCP host (for example Claude Desktop, Claude Code or Codex). See the [Claude Desktop and Claude Code examples](README.md) and the [review skill](skills/ielts-review/SKILL.md). Host model access and quotas are separate.

The host can hand over typed answers or text transcribed from an image. The engine validates imported question sets, grades against the answer key, checks quotes and records mistake causes and review results. By default it stores JSON in `~/.ielts-review-lab`; it neither shares nor syncs the browser library.

For a repeat attempt, confirm the source with `list_sets`, then pass `module`, the existing `set_id` and new answers to `ingest_passage`. Do not reimport the material by `source`. For revised questions or keys, use an early version prefix and verify the new set ID will be distinct before importing. Importing to the same normalized ID can overwrite the earlier set even if some later validation fails.

## Data, backups and model requests

Browser summaries do not retain the full source by default, but source saved in the question library or ingested by MCP can be kept locally. Enabling an external model or host can send material off-device. With the Vercel proxy route, the proxy processes the API key and request variables before forwarding them to the provider.

**Full learning-data backup:** The export omits the dedicated API-key settings but may include saved source text and model audit entries. Restore can overwrite supported sections; it does not merge data or import model audit history. The success notice does not confirm every write. Keep the original JSON private and back up any existing destination data. After reloading, verify identifiable saved sets, review entries and any mistake or review collections you need before clearing the old profile.

**Reproduction bundle:** This is a separate export without dedicated raw-input fields. Model output can quote source text, and the v0.4 multi-entry export can truncate older records. Inspect the file before sharing; do not treat it as a complete backup.

## Development

```bash
npm run check
npm run ielts:check-template-versions
```

The [recorded Ubuntu CI run](https://github.com/roclee2692/ielts-review-lab/actions/runs/40476473055/job/122095832959) used Node 22.23.3 and passed lint, type checks, 155 tests across 15 files, the build, generated-harness checks and template fixtures. It did not run Playwright. To run the separate browser suite:

```bash
npx playwright install chromium
npm run test:e2e
```


- [Architecture](docs/ielts/ARCHITECTURE.md)
- [Rule sources](docs/ielts/RULES.md)
- [Model templates](docs/ielts/PROMPTS.md)
- [Review and audit](docs/ielts/REVIEW_AND_AUDIT.md)
- [Roadmap](docs/ROADMAP.md)

## License and origin

[MIT](LICENSE). Originally developed in CS Hub and now maintained independently; the standalone repository and its checks are separate from the upstream integration draft.
