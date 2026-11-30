# Spec Delta

## ADDED Requirements

### Requirement: WebServer stop and killTree release all background resources

On `WebServer.stop()`, the server SHALL stop all background hook retry workers, the skill auto-review interval, and daily maintenance timers cleanly, and `killTree` SHALL escalate `SIGTERM` to `SIGKILL` after a bounded grace timeout.

#### Scenario: Embedded web server steps aside

- **WHEN** `WebServer.stop()` runs after another OMMS copy takes over the port
- **THEN** daily maintenance, skill auto-review intervals, and hook retry workers SHALL all stop without leaking timers

#### Scenario: Hung child during web update

- **WHEN** `killTree` sends `SIGTERM` to an update child that ignores `SIGTERM`
- **THEN** `killTree` SHALL escalate to `SIGKILL` after the timeout so `WebUpdate` does not stay wedged in `"installing"`

### Requirement: CLI web controls include Basic Auth and handle wildcard bind addresses

`web-update-command`, `web-command` (`web install`), and `web-power` SHALL send Basic Auth headers alongside the local API token when `webServerAuthPassword` is configured, and `webServerUrl` SHALL map wildcard `0.0.0.0` and `::` bind addresses to `127.0.0.1` and `[::1]` for client self-probes.

#### Scenario: Running web update with Basic Auth enabled

- **WHEN** `webServerAuthPassword` is set and the user runs `om-memory-system web update`
- **THEN** the handover request SHALL include Basic Auth and succeed instead of failing with `401`

### Requirement: Node HTTP streaming handles response stream errors safely

The Node HTTP adapter in `serve-fetch.ts` SHALL attach an `'error'` handler (or `stream.pipeline`) to `Readable.fromWeb(webRes.body)` so an erroring response stream destroys the socket cleanly instead of throwing an uncaught exception.

#### Scenario: Response stream rejects mid-flight

- **WHEN** an API response stream errors after headers are sent
- **THEN** the Node server process SHALL stay running without an unhandled `'error'` crash
