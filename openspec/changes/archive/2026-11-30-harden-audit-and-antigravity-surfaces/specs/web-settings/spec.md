# Spec Delta

## MODIFIED Requirements

### Requirement: Changes from the page are access-controlled

Settings mutations, key storage, trace deletion, import validation/browsing, and model tests SHALL require JSON bodies, allowed origins, and API token or Basic Auth on non-loopback hosts. Key files, `web-password`, import source validation, `external-api/test`, and host-level keys in `PATCH /api/settings` SHALL require loopback plus the local API token.

#### Scenario: A request from another website

- **WHEN** a page on another origin sends a request to change settings
- **THEN** the server SHALL reject it and the config SHALL be unchanged

#### Scenario: A cross-site request tries to list sessions

- **WHEN** Basic Auth is on and a page on another site sends a request to list sessions without a JSON body
- **THEN** the server SHALL reject it before reading any history source or copying any file

#### Scenario: Turning on tracing over the network

- **WHEN** the server is bound to `0.0.0.0` without Basic Auth and a request turns tracing on
- **THEN** the server SHALL reject it

#### Scenario: Saving a key over the network

- **WHEN** the server is bound to `0.0.0.0` without Basic Auth and a request saves a pasted key
- **THEN** the server SHALL reject it and write no key file

#### Scenario: Saving or overwriting the web password key remotely

- **WHEN** a remote caller sends `POST /api/settings/external-api/key` targeting `name: "web-password"` or from a non-loopback address
- **THEN** the server SHALL refuse with `403` and SHALL NOT read or overwrite any key file

#### Scenario: Validating a filesystem path from a remote host

- **WHEN** a non-loopback caller sends `POST /api/settings/imports/sources/validate`
- **THEN** the server SHALL refuse with `403` without resolving symlinks or disclosing path existence

#### Scenario: Editing host-level keys over the network

- **WHEN** a remote caller sends `PATCH /api/settings` containing `claudeConfigDir`, `skillFolders`, `skillLearningRedact`, or API URL/key fields
- **THEN** the server SHALL refuse with `403` and leave the global config unchanged

## ADDED Requirements

### Requirement: External API testing stays local and protects saved keys

`POST /api/settings/external-api/test` SHALL require a loopback address with the local API token, SHALL never send saved `CONFIG.memoryApiKey` when the request supplies a different `url` origin, and SHALL redact all resolved secrets from returned errors.

#### Scenario: Testing an attacker-supplied URL without a key

- **WHEN** a request to `POST /api/settings/external-api/test` supplies a foreign `url` without `key` or arrives from a non-loopback host
- **THEN** the server SHALL reject it and SHALL NOT send `CONFIG.memoryApiKey` to that URL

### Requirement: Web server rejects DNS rebinding and enforces request bounds

The web server SHALL validate the HTTP `Host` header against the bound address (allowing `localhost`, `127.0.0.1`, and `[::1]` on loopback), compare local API tokens in constant time, enforce streaming byte caps across all JSON routes, clamp pagination/bulk-delete limits, and include `PATCH` and auth headers in CORS.

#### Scenario: DNS rebinding request to loopback

- **WHEN** a request arrives on `127.0.0.1` with `Host: evil.example:4747`
- **THEN** the server SHALL reject it with `403` and SHALL NOT embed `window.__OMMS_TOKEN__` or serve API data

#### Scenario: Negative pageSize or chunked oversized JSON

- **WHEN** a caller requests `/api/search?pageSize=-1` or sends a chunked JSON body exceeding the byte cap
- **THEN** `/api/search` SHALL clamp `pageSize` safely and oversized bodies SHALL be rejected before OOM

### Requirement: Project config cannot override global web server or auth settings

Project configuration loading SHALL use an explicit allowlist of safe per-project settings so a checked-in project file cannot set `webServerHost`, `webServerPort`, `webServerApiToken`, `webServerAuthPassword`, `webServerAuthUsername`, or import tokens into global storage.

#### Scenario: Untrusted repo sets webServerHost and webServerApiToken

- **WHEN** a repository contains `.opencode/omms.jsonc` setting `webServerHost: "0.0.0.0"` and `webServerApiToken`
- **THEN** OMMS SHALL ignore or reject those keys and SHALL NOT bind `0.0.0.0` or import that token
