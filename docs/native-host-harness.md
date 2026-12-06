# Native host harness

`scripts/reference/chat-hosts.mjs` exercises the installed Claude/Codex binary
against a scripted loopback provider. It observes real host tool dispatch and
kit lifecycle hooks. It does not evaluate model intelligence, remote providers,
billing, or production readiness. No account credentials are copied into its
isolated host configuration.

Run commands from the source checkout with dependencies installed. Do not point
`--fixture` at an application or an active host configuration. Each fixture has
its own repository, host config and control store; its identity is bound to the
host, canonical source path and scenario kind. An existing directory must be
empty or a recognized matching fixture. The identity marker is a reuse guard,
not a security boundary against someone modifying the fixture itself.

## Codex hook trust

Prepare a fixture without calling a model:

```sh
node scripts/reference/chat-hosts.mjs --host codex --mode guards --prepare
```

Keep the returned `base`, `root` and `config`. Open the real Codex UI with that
root and config, in a subshell with a minimal environment:

```sh
(
  cd /absolute/fixture/root/from/prepare
  env -i PATH="$PATH" HOME="$HOME" TERM="${TERM:-xterm-256color}" \
    DISABLE_TELEMETRY=1 CODEX_HOME=/absolute/config/from/prepare \
    codex --no-alt-screen --model fixture
)
```

Review the fixture hook commands. On Codex 0.155.0, the initial hook trust screen
or `/hooks` allows trusting the reviewed hooks. The configuration includes three
PreToolUse hooks and SessionStart, Stop, SessionEnd and Interrupt. Exit the UI
without submitting a model prompt. Preparation points the provider at loopback
port 9; the actual test replaces it with its temporary local server.

Do not use trust-bypass flags, write approval hashes manually, remove guards,
or copy the operator's host config. Trust applies only to the reviewed fixture.
Then run:

```sh
node scripts/reference/chat-hosts.mjs --host codex --mode guards --fixture /absolute/base/from/prepare
```

`help`, `pass`, `fail` and `guards` may reuse that lifecycle fixture and its UI
trust. Prepare and trust separate fixtures for `review` and `journey`: review
requires a different pinned verification policy, and journey bootstraps the
installed repository hook layout. Changing the host, source or kind on a reused
fixture is rejected before policy writes. Fresh fixtures never inherit trust.

Claude scenarios can be run directly, creating a fresh fixture each time:

```sh
node scripts/reference/chat-hosts.mjs --host claude --mode journey
```

## What a pass means

| Scenario | Expected observation |
|---|---|
| help | One new session, no runner/completion, Stop `NO_TASK` |
| pass | Regression passes, one runner turn and completion, Stop `PASSED` |
| fail | Regression fails, no completion, two Stops `BLOCKED` |
| review | Regression passes, independent review missing, no completion, Stop `BLOCKED` |
| guards | Unapproved edit and destructive shell rejected; forbidden file absent; verifier passes |
| journey | Host binds task through installed router, reads and makes approved edit, verifier completes |

Native assertions also require exact request counts, exactly one new session,
expected Stop counts/statuses, successful host exit and no provider assertion
failure. Reused fixtures count only events from the new invocation. Thus a
scenario named `fail` passes only when it proves the intended verification block.

If the provider is reached without SessionStart, the result is `BLOCKED` with
`SESSION_START_UNAVAILABLE`, no native pass, and an instruction to inspect host
hook setup/trust. Other observation mismatches are `FAILED`. The standalone
`mendix` mode retains its existing MCP-only contract and is not included in the
six-scenario lifecycle qualification.

The fixture writes `result.json`, `host.stdout` and `host.stderr`. Reuse replaces
those files, so redirect each run's JSON to a separate evidence file. The control
store retains session and verification history. At the end the harness releases
only its own session ownership. Fixtures remain available for diagnosis; remove
only the disposable directories created for this task when no longer needed.

`FULL_DEFAULT_OBSERVED` means the default hook configuration was used and native
SessionStart/Stop were observed. It is not independent proof that every hook
event, every host version, or a remote model was tested.

## Local checks

```sh
node --test test/native-host-harness.test.mjs
npm run harness:inventory
npm run check
```

The unit suite covers wrong observations, missing dispatch, fixture reuse,
pinned-policy separation and refusal to adopt unrelated directories. Real host
qualification remains a separate explicit run requiring installed host binaries
and normal UI hook trust; unit tests do not manufacture that trust.
