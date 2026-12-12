# ketan365.store fresh installation - 12 December 2026

The Hostinger gateway serves the H&T frontend and forwards API requests to
https://ht-ketan365-api.onrender.com. The separate FastAPI service runs H&T PR 25
at commit 06acf43f973449a3db0dffe94ab54f22e96b4b71 and uses the new Hostinger
MariaDB database. The original Render backend and database remain intact.

The frontend is built from that same H&T commit with the included
`fresh-start-storage.patch` applied. The patch assigns separate browser storage
keys to this fresh installation, so previous sessions, offline drafts and quick
selections are preserved in the browser but not reused with the new database.
It includes a regression test for an old and new account sharing the same ID.

To reproduce the frontend, check out the H&T commit above, apply
`fresh-start-storage.patch` with `git apply`, then run `npm ci`, `npm test` and
`npm run build` from its frontend directory. Copy frontend/dist into this
directory's public directory. All 30 frontend tests and the production build
passed for this release. Hostinger runs the existing Node 22 gateway using
`npm run build` and `npm start`.

The TRAVELONE repository's dedicated hostinger-ht-20261206 branch is the existing
Hostinger deployment source. This release changes only hostinger-ht; TravelOne
main is not changed.

Rollback reference: the previous Hostinger deployment used gateway commit
944c8b8e44fa4759181a0f4f5097df8e307fc1e8 and the original upstream
https://h-and-t-contract-fci-un0p.onrender.com. A frontend rollback does not
restore database contents or move records entered into the fresh installation.
Preserve any fresh records when assessing rollback.

Secrets are configured privately in the Render service and are not included in
this directory.
