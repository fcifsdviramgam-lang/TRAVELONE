# Hostinger deployment

The dedicated deployment branch starts the Node.js app from a private release
on the same hosting account. The launcher verifies the SHA-256 digest before
extracting it. Only the app's public directory serves static assets.

Upload a versioned ZIP to the site's private hbuilds directory before updating
the filename and digest in release.cjs. Keep the previous ZIP available for
rollback. Align package-lock.json with the runtime dependencies of the release.
Keep database credentials and the signing key in Hostinger environment variables.

After deployment, check /_hostinger/health, /health, sign-in and dashboard access.
Application rollback does not roll back data. Use a compatible schema and keep
the site's database and offline browser storage intact.

## Minimal entry update for ketan365.store

The frontend baseline is fcifsdviramgam-lang/H-T-CONTRACT-FOR-FCI at
02ce917f3afee10feb015989f62fb57131528754 with fresh-start-storage.patch applied.
Apply minimal-entry.patch next from that repository root with patch -p1.
Run npm ci, npm test and npm run build in frontend. Copy the resulting index
and hashed assets into public in the private release and this mirror.
Keep the prior asset pair during the rollout for cached pages.

The private runtime baseline is ketan365_20261212_160143.zip. Apply
runtime-entry.patch at its root with LF-normalized text. It includes the
isolated verify.cjs checks. Never run the fixture against production.
No schema migration or browser storage reset is required.

The billing form uses the period recorded on approved workslips with the
same fallback as photo review. Multiple slips span the earliest start to the
latest end. Unedited tax percentages use the contract defaults on the server.
Verify those defaults against the contract before approving drafts.

### 13 December 2026

The built React client incorporates the site’s Gang & Truck Reports, workslip
date shortcuts, editable suggested codes and Same as Loaded action. It uses
the signed-in client for requests. No extra script, token capture or global
form interception is needed. The gang view uses the transaction work date,
includes pending work, excludes cancellations and counts handling, not stock.
The report withholds totals on an incomplete load. Keep the previous private
release and any site-specific customizations for rollback.

## Workspaces 1.1.0

Use the verified private 1.1.0 release. The earlier minimal-entry patches refer to the previous version only. This version introduces workspace-aware tables. At the first start the upgrade checks the existing owner and migration revision. It copies the main workspace rows and original IDs in dependency order in one transaction. The old tables stay untouched. Each restart checks the owner marker before serving the API.

Access to administrator management requires the original owner. New administrators start with an independent workspace and default settings. The application requires unique login names. Business codes and retry keys are local to each workspace.

Verify the two health routes, the served index and the protected workspace route after deployment. After new writes, do not redeploy a pre-workspace build without reconciling changes. Older builds read the original snapshot.
