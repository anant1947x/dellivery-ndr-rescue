# Operations

## Runtime boundaries

Use one Node process with a persistent local volume. SQLite runs in WAL mode. A conversation and its pending write are saved together. The in-process queue serialises turns per contact. Rate windows are per API key, with 30 attempts in a rolling minute including retries. Workers poll due rows every five seconds. Never scale this deployment horizontally without shared locks, scheduling and quota control.

A new poll starts every three minutes when a desk tenant is configured. A scan already in flight prevents overlap. Full rescans compensate for shifting offset pages. A new or shifted record can be delayed until the next scan. The desk shows scan state. The public deployment is isolated demo + opt-in sandbox and eval. It never auto-connects a visitor to the operator's tenant.

## Host procedure

The supplied scripts target a Linux VM with Node 22.16+ in /opt/node, systemd, Nginx and an existing Certbot account. The compiled bundle is platform-independent. Production dependencies are installed on the target. See [private telephone configuration](voice.md) before enabling calls. Use a trusted SSH host alias with a verified host key. No credentials belong in this repo.

```sh
npm ci
npm test
npm run build
scp deploy/release.sh YOUR_VM:relay-release.sh
tar -czf - agent server dist package.json package-lock.json deploy | \
  ssh YOUR_VM 'sudo bash relay-release.sh'
```

After checking DNS, provision the new virtual host once.

```sh
ssh YOUR_VM 'sudo bash /opt/relay-ndr/current/deploy/https.sh YOUR_DEDICATED_HOSTNAME'
```

The app binds to 127.0.0.1:3187 as relay-ndr. The service caps RAM at 384 MiB and CPU at 70% of one core. Releases only restart relay-ndr. TLS setup validates config before a graceful proxy reload. Run the smoke check with a **new disposable tenant**. The sandbox reused one phone across all newly generated incidents in our test, so STOP at the end blocks another run on that tenant by design.

## Recovery

- For a lost acknowledgement, inspect the timeline and TMS shipment first. The same idempotency key is retried. A terminal rejection goes to review. No new operation may be inferred from an unknown result.
- For a bad application release, point /opt/relay-ndr/current at the previous reviewed release directory and restart relay-ndr only. Validate /health and a synthetic thread. Keep the database and state key together.
- For a host migration, stop only Relay, back up the private state directory and restore the same state secret. Keep it out of Git, build artifacts and support tickets. A real rollout needs managed key storage, approved retention, authenticated delivery identities, role-based desk access and suppression imports.
- For a credential leak, revoke the affected test key, stop using the tenant and remove its state under an approved retention procedure. Demo sessions are pruned after 48 hours of inactivity. The pilot retains real sandbox rows for recovery and suppression. No automated commercial retention policy is assumed.
