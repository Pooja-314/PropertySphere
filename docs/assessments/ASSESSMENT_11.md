# Assessment 11 - Property CI/CD

## Objective
Automate tests, linting, security scans, Docker builds, staging deployment and controlled releases.

## Implementation details
`ci.yml`: API lint + tests with Postgres service and coverage, web lint/tests/build, analytics ruff/pytest, Playwright e2e on a live stack, security (gitleaks, npm audit, pip-audit, Trivy), Docker builds. `deploy.yml`: staging on `main` via Render deploy hooks, production on `v*` tags behind the `production` environment approval (GitHub Pages + Render), smoke test. `backup.yml`: nightly dump + restore validation.

## Files / modules involved
`.github/workflows/{ci,deploy,backup}.yml`

## Technical decisions
Only free GitHub-hosted runners and free actions; deploy hooks keep credentials in GitHub secrets.

## Functional evidence
Workflow YAML validated locally.

## Automated test references
The workflows run the same commands executed locally (see TESTING.md).

## Execution results
Not yet executed on GitHub (repository not pushed from this environment).

## Known limitations
Audit gate fails on critical, reports high (accepted tooling advisories documented).

## How to run / demonstrate
See the repository [README](../../README.md) (Docker or local setup) and [TESTING.md](../TESTING.md). Demo accounts: `owner@`, `broker@`, `tenant@`, `prospect@`, `facility@`, `admin@propertysphere.demo` / `Demo@1234`.
