// The manifest's exports point at src for the workspace; publishConfig points them at dist.
// Only pnpm applies publishConfig, so any other client would publish a package that cannot
// be imported.
if (!process.env.npm_config_user_agent?.startsWith('pnpm/')) {
  console.error('Publish chit-ledger with `pnpm publish`, which points its exports at dist.')
  process.exit(1)
}
