Implement a new VS Code extension that shows current Codex and Claude usage limits.

## Goal

Create one VS Code extension that works in:

1. normal VS Code windows
2. the VS Code Agents window

The extension must show current usage for both Codex and Claude, with emphasis on:

- current 5-hour usage
- weekly usage
- reset times when available
- last successful refresh time
- stale/error state

Do not integrate with GitHub Copilot.

This extension is only for Codex and Claude usage information.

## Repository

Create or work in:

`left-code/vscode-ai-usage`

If the repository already exists, inspect the current code before making changes.

If it does not exist, create a clean VS Code extension structure using TypeScript.

## Core requirements

The extension must provide a dedicated view named:

`AI Usage`

It must work in both:

- normal VS Code
- VS Code Agents window

Use the VS Code Agents-window extension support mechanism so the same extension works in both environments.

Do not create separate extensions for normal VS Code and Agents view.

## UI

Prefer a `WebviewView` because usage is easier to understand with progress bars.

The UI should be compact and visually consistent with VS Code.

Target layout:

```text
AI USAGE

CODEX

5h       ███████░░░░░░░  34%
Weekly   ████████████░░░  62%

5h reset       14:20
Weekly reset   Friday


CLAUDE

5h       ███░░░░░░░░░░░  19%
Weekly   ████████░░░░░░░  43%

5h reset       16:00
Weekly reset   Monday


Updated 13:12                  ↻
```

Use native VS Code theme variables.

Do not hard-code light or dark colors.

The view must work correctly with:

- light theme
- dark theme
- high contrast theme

## Usage providers

Create a clean provider abstraction.

For example:

```ts
interface UsageProvider {
    readonly id: string;
    readonly displayName: string;

    getUsage(signal?: AbortSignal): Promise<ProviderUsage>;
}
```

Suggested model:

```ts
interface ProviderUsage {
    fiveHour?: UsageWindow;
    weekly?: UsageWindow;

    fetchedAt: Date;

    error?: string;
}

interface UsageWindow {
    usedPercent?: number;
    remainingPercent?: number;
    resetsAt?: Date;
}
```

Do not tightly couple the UI to the CLI output format.

The provider layer must normalize external data before it reaches the UI.

## Codex provider

Use the existing locally authenticated Codex environment.

Prefer an existing CLI/tool that can return structured usage information.

Possible source:

`codex-cli-usage`

Use JSON/structured output if supported.

Do not scrape terminal-rendered text unless there is no structured alternative.

Do not ask the user for an OpenAI API key.

Do not use an OpenAI API key.

Do not implement OpenAI authentication.

Use the user's existing Codex authentication/session.

## Claude provider

Use the existing locally authenticated Claude Code environment.

Possible source:

`ccusage`

Use JSON/structured output if supported.

Do not ask the user for an Anthropic API key.

Do not implement Anthropic authentication.

Use the user's existing Claude Code authentication/session and local usage data.

## Important: inspect the actual tools

Before implementing parsers:

1. inspect the current installed versions and supported commands of:
   - `codex-cli-usage`
   - `ccusage`

2. determine their actual structured/JSON output

3. implement against the real output

Do not guess command-line options or JSON schemas.

If several commands are possible, prefer the most stable structured interface.

Document the selected commands in the README.

## Process execution

Create a reusable process execution abstraction.

For example:

```ts
interface CommandRunner {
    run(
        command: string,
        args: readonly string[],
        options?: RunOptions
    ): Promise<CommandResult>;
}
```

Requirements:

- timeout
- stdout capture
- stderr capture
- exit code handling
- cancellation support where practical
- Windows support
- Linux support
- WSL-friendly behavior where practical

Do not use shell command concatenation when direct process arguments can be used.

Avoid command injection risks.

## Refresh behavior

This part is important.

The old terminal integration became stuck on old usage values.

Do not repeat that design.

The extension must own refresh state explicitly.

Requirements:

- automatic refresh every 2 minutes by default
- manual Refresh command
- refresh when the view becomes visible
- refresh after extension activation
- configurable refresh interval
- reasonable minimum interval, for example 30 seconds
- prevent overlapping refresh operations

Suggested setting:

```text
aiUsage.refreshIntervalMinutes
```

Default:

```text
2
```

## Stale data handling

Never silently present old values as if they were current.

Track separately:

- last refresh attempt
- last successful refresh
- current data age

If a provider refresh fails but old data exists, show something like:

```text
Codex

5h       34%
Weekly   62%

⚠ Last refresh failed
Last successful update: 13:08
```

If there is no valid data:

```text
Codex

Usage unavailable

codex-cli-usage was not found
```

A failed refresh must not overwrite a previous successful snapshot with empty values.

## Multi-window behavior

The extension can be active in:

- normal VS Code
- Agents window

at the same time.

Do not assume there is only one extension host.

The implementation must tolerate both instances refreshing independently.

Do not rely on an in-memory singleton existing across VS Code windows.

A short-lived shared disk cache is acceptable if useful, but it is not required.

If you implement shared caching:

- cache structured normalized data
- include a timestamp
- use a short TTL
- perform atomic writes
- never treat stale cache data as current
- never make the cache the only source of truth

The previous Oh My Posh design failed because old cache data could remain visible indefinitely.

Avoid that failure mode.

## VS Code integration

Add:

### View

`AI Usage`

Prefer a dedicated view container in the Secondary Sidebar if supported cleanly.

If that causes compatibility problems, use another standard extension view location.

Do not depend on undocumented internal VS Code APIs.

### Commands

Implement:

```text
AI Usage: Refresh
AI Usage: Open Codex Usage
AI Usage: Open Claude Usage
```

`Refresh` must update both providers.

The provider-specific commands should open the most useful native/local usage interface available.

If there is no reliable way to open provider usage, omit that command rather than inventing behavior.

### Status bar

Do not add a status-bar item in version 1.

The main UI is the AI Usage view.

## Agents window support

Configure the extension so it is supported by the VS Code Agents window.

The extension must remain one package and one extension ID.

Document any required VS Code setting such as Agents-window extension support.

Do not use Copilot APIs.

Do not depend on GitHub Copilot being installed.

## Configuration

Add settings such as:

```text
aiUsage.refreshIntervalMinutes
aiUsage.codex.enabled
aiUsage.claude.enabled
```

Defaults:

```text
refreshIntervalMinutes = 2
codex.enabled = true
claude.enabled = true
```

If useful, allow executable-path overrides:

```text
aiUsage.codex.command
aiUsage.claude.command
```

Do not require the user to configure these when the executables can be found through `PATH`.

## Discovery

For each CLI:

1. try configured executable path
2. try PATH
3. provide a clear error if not found

Do not scan arbitrary directories.

## Error handling

Handle at least:

- executable not installed
- executable not on PATH
- CLI exits non-zero
- CLI hangs
- malformed JSON
- authentication expired
- usage unavailable
- partial data
- one provider succeeds while the other fails

A Claude failure must not prevent Codex usage from rendering.

A Codex failure must not prevent Claude usage from rendering.

## Architecture

Keep responsibilities separated.

Suggested structure:

```text
src/
  extension.ts

  commands/
    registerCommands.ts

  providers/
    usageProvider.ts
    codexUsageProvider.ts
    claudeUsageProvider.ts

  services/
    usageService.ts
    commandRunner.ts

  views/
    aiUsageViewProvider.ts

  models/
    usage.ts

  utils/
    percentage.ts
    time.ts
```

You may improve this layout if the repository architecture suggests something better.

## Usage service

Create a service responsible for:

- coordinating providers
- refresh
- last-successful state
- stale state
- refresh locking
- publishing change notifications to the UI

For example:

```ts
interface UsageSnapshot {
    codex?: ProviderState;
    claude?: ProviderState;
    refreshedAt: Date;
}

interface ProviderState {
    data?: ProviderUsage;
    lastAttemptAt?: Date;
    lastSuccessAt?: Date;
    error?: string;
}
```

## UI behavior

For each provider:

Show:

- provider name
- 5-hour percentage
- weekly percentage
- reset information
- provider error if present

Progress bars must clamp values to:

```text
0..100
```

Do not crash on:

- missing fields
- unknown reset time
- values above 100
- negative values
- malformed provider output

## Security

Do not:

- read API keys
- store API keys
- log authentication tokens
- log CLI session data
- send telemetry
- make external network calls directly
- send usage data anywhere

The extension should only invoke local tools and render normalized results.

## Logging

Create an OutputChannel:

```text
AI Usage
```

Log useful diagnostic information such as:

- refresh started
- provider command failed
- parse failed
- timeout occurred

Do not log credentials or full sensitive CLI output.

Keep verbose raw output behind a development/debug option if necessary.

## Tests

Add meaningful tests.

At minimum test:

### Codex parser

- valid output
- missing values
- malformed output
- reset values

### Claude parser

- valid output
- missing values
- malformed output
- reset values

### Usage service

- successful refresh
- one provider failing
- both providers failing
- previous good data preserved after failure
- overlapping refresh prevented
- stale state

### Percentage handling

- negative values
- 0
- values between 0 and 100
- 100
- values above 100

Do not make tests depend on real Codex or Claude accounts.

Use fixtures for CLI output.

## Development quality

Use:

- TypeScript strict mode
- ESLint
- Prettier or the existing formatter
- clear types
- no `any` unless there is a strong reason
- async APIs correctly
- disposable VS Code resources correctly
- proper cleanup in `deactivate`

Avoid large classes.

Avoid unnecessary abstractions.

Do not introduce a framework for the Webview.

Plain HTML/CSS/TypeScript is enough.

## README

Create a useful README that explains:

### What it does

Shows Codex and Claude usage inside VS Code.

### Supported environments

- normal VS Code
- VS Code Agents window

### Requirements

List the actual required tools after inspecting them.

### Installation

Development installation and VSIX installation.

### Agents window

Explain how to enable/use the extension in the Agents window.

### Configuration

Document all settings.

### Troubleshooting

Cover:

- Codex usage unavailable
- Claude usage unavailable
- CLI not found
- stale value warning
- authentication/session problems

## Packaging

Ensure:

```bash
npm install
npm run compile
npm test
```

work.

Add VSIX packaging support with `@vscode/vsce`.

The extension should be installable locally as one `.vsix`.

## Version 1 scope

Implement only:

- Codex usage
- Claude usage
- 5-hour usage
- weekly usage
- reset information
- automatic refresh
- manual refresh
- stale/error handling
- normal VS Code support
- Agents window support

Do not implement:

- Oh My Posh integration
- terminal prompt integration
- GitHub Copilot usage
- cloud service/backend
- login UI
- API-key management
- usage history database
- charts over time
- notifications
- usage prediction
- cost calculation

These can be future features.

## Implementation process

Follow this order:

1. inspect available Codex and Claude usage CLI commands
2. determine real structured output
3. create the VS Code extension skeleton
4. implement normalized models
5. implement command runner
6. implement Codex provider
7. implement Claude provider
8. implement usage service
9. implement Webview View
10. add refresh and commands
11. add Agents-window support
12. add settings
13. add tests
14. run all tests and lint/build checks
15. package a VSIX
16. update README

Do not stop after scaffolding.

Implement the complete working extension.

## Final verification

Before finishing, verify:

```text
[ ] extension activates successfully
[ ] AI Usage view appears in normal VS Code
[ ] AI Usage view works in Agents window
[ ] Codex usage loads
[ ] Claude usage loads
[ ] manual refresh works
[ ] automatic refresh works
[ ] one provider can fail independently
[ ] stale data is visibly marked
[ ] old data is never silently shown as current
[ ] no API keys are required
[ ] tests pass
[ ] compile passes
[ ] VSIX can be produced
```

At the end, report:

1. files created/changed
2. architecture used
3. exact Codex command used
4. exact Claude command used
5. how Agents-window support was implemented
6. test results
7. build results
8. generated VSIX path
9. any known limitations