# Changelog

## Unreleased

- Update build and release tooling dependencies to fix all `npm audit` findings (development only; the published extension has no runtime dependencies). `@vscode/vsce` uses `minimatch` 11 through an `overrides` entry.
- Release workflow uses `actions/checkout@v7` and `actions/setup-node@v7`, which run on Node 24 (GitHub is retiring Node 20 for actions).

## 0.1.5

- Includes all 0.1.4 changes. 0.1.4 was released on GitHub only, because its Marketplace publish failed.
- Release workflow publishes to the Marketplace with Trusted Publishing (OIDC) instead of a Personal Access Token, and can be re-run after a failed publish.

## 0.1.4

- Support the shared `usage-v1` JSON format that `codex-cli-usage` and `ccusage` print since 0.5.x. Older tool versions keep working.
- When a tool fails but still prints a `usage-v1` document, show its `error` (for example "Codex is not signed in … run codex login") instead of the raw JSON.

## 0.1.3

- Show usage as percent **used** or percent **left**. Switch with the `Used | Left` toggle in the view, the view-title button, **AI Usage: Toggle Used / Left**, or the details drawer. The choice is stored in the new `aiUsage.display` setting and applies to the view, the status bar and the text summary.
- Bar colours always follow percent used, so a nearly exhausted limit stays red in both modes.
- The text summary heading now says which mode is shown, e.g. `AI USAGE (percent used)`.

## 0.1.2

- First release published through the automated release workflow.
