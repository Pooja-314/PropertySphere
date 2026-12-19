# Assessment 10 - Git collaboration

## Objective
Use protected branches, PR reviews, migration governance, release tags and documented issue tracking.

## Implementation details
CONTRIBUTING (branch naming, Conventional Commits, branch protection command), CODEOWNERS, PR template with migration/security checklist, issue templates (bug with severity, feature), Dependabot, migration governance, RELEASE process with SemVer tags and environment approvals, CHANGELOG.

## Files / modules involved
`.github/`, `CONTRIBUTING.md`, `RELEASE.md`, `CHANGELOG.md`, `docs/architecture/migration-governance.md`

## Technical decisions
Protected `main` with required checks and code-owner review; additive-first migrations; tags drive production deploys.

## Functional evidence
Local repository history with meaningful commits (see `git log`).

## Automated test references
CI workflow gates PRs.

## Execution results
Repository prepared; branch protection must be enabled once on GitHub (command provided).

## Known limitations
This environment could not push to GitHub (no write access), so PRs/tags exist only after the user pushes.

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
