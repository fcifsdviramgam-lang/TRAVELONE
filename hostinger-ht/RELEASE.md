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
