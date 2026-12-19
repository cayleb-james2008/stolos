# Security policy

## Scope

Fleet IDE (Stolos) is a local-first app: its daemon binds to `127.0.0.1` only, serves no remote
assets, and stores everything under `~/.local/share/fleet-ide/`. It has no accounts and no
credentials of its own — engine login belongs to `fx`. Reports about path confinement, secret-file
refusal, the loopback/mutation guards, or the proof gate are in scope. Reports that need a
non-loopback bind or a weakened guard are not: those guards are deliberate (see `AGENTS.md`).

## Reporting a vulnerability

Please report privately through GitHub's private vulnerability reporting on this repository
(Repository → Security → Advisories → Report a vulnerability), or open a public issue that
describes the problem area without exploit details and asks for a private channel. Never include
secrets, tokens, or private workspace contents in a report.

## Supported versions

Only the latest release on `main` is supported. Fix whichever you run from `main`.

## Response

This is a small local project maintained in spare cycles. Expect an acknowledgement within a few
days; fixes land as ordinary commits with a regression test, and the changelog notes security
fixes.
