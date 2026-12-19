# Contributing & Git collaboration

## Branching
- `main` is protected: PR required, 1 approving review (CODEOWNERS), all CI checks green (`API`, `Web`, `Analytics`, `Playwright`, `Security`, `Docker`), linear history, no force-push, conversation resolution required.
- Work on short-lived branches: `feat/<scope>`, `fix/<scope>`, `chore/<scope>`, `db/<migration-name>`.
- Commit messages follow Conventional Commits (`feat(leases): ...`, `fix(payments): ...`).

### Enabling branch protection (one-time, repository settings or CLI)
```bash
gh api -X PUT repos/Pooja-314/propertysphere/branches/main/protection \
  -F required_status_checks.strict=true \
  -f 'required_status_checks.contexts[]=API lint + tests (Postgres)' \
  -f 'required_status_checks.contexts[]=Web lint + tests + build' \
  -f 'required_status_checks.contexts[]=Analytics lint + tests' \
  -F enforce_admins=true -F required_pull_request_reviews.required_approving_review_count=1 \
  -F required_pull_request_reviews.require_code_owner_reviews=true \
  -F required_linear_history=true -F allow_force_pushes=false -F restrictions=
```

## Pull requests
Use the PR template. A PR touching `prisma/` must follow [migration governance](docs/architecture/migration-governance.md). New endpoints need OpenAPI entries (CI test `openapi.test.ts` fails if a documented route is missing) and regenerated Postman (`npm run docs:postman`).

## Issues
Bug reports and feature requests use the templates in `.github/ISSUE_TEMPLATE`. Severity S1 (data integrity/security) follows the incident runbooks in `docs/incidents`.
