# Security policy

ReelChain is a local-first app. API keys you enter are stored in your
browser and sent only to the provider you chose. The optional export worker
is designed for a private network and requires a shared secret
(`REELCHAIN_WORKER_SECRET`).

## Reporting a vulnerability

Please don't open a public issue for security problems. Use GitHub's
**private vulnerability reporting** instead: on the repository page, open
the **Security** tab and click **Report a vulnerability**.

Include what's affected (web app, API or export worker), steps to
reproduce, and the impact you expect. I'll acknowledge reports as soon as
I can and keep you updated on the fix.

## Scope notes

- Don't expose the export worker directly to the public internet.
- `REELCHAIN_WORKER_ALLOW_NO_AUTH=1` disables worker auth. It's for local
  experiments only.
