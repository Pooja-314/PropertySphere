# Release process

1. Merge to `main` via reviewed PR → CI runs; `Deploy` workflow triggers Render **staging** deploy hooks (if configured).
2. Verify staging: `/ready`, Playwright smoke, reconciliation endpoint `ok: true`.
3. Update `CHANGELOG.md`, then tag: `git tag -a v1.0.0 -m "PropertySphere 1.0.0" && git push origin v1.0.0`.
4. The tag triggers the **production** job, gated by the GitHub `production` environment (required reviewer). It deploys the web build to GitHub Pages and calls the production Render deploy hooks, then smoke-tests `/ready`.
5. Rollback: re-run the deploy workflow on the previous tag (Render also keeps previous deploys for one-click rollback). Migrations are additive (see migration governance) so the previous API version stays compatible.

Versioning: SemVer. API is versioned in the path (`/api/v1`); breaking changes require `/api/v2`.
