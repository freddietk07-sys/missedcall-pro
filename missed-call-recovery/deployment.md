# Deployment Guide

## Recommended First Step

Deploy the public MissedCall Pro website before buying a Twilio number:

```text
missedcall-pro-site/
```

Use Vercel for this website. It gives you a public HTTPS domain quickly, which can be used as the business website during Twilio verification.

Do not use Vercel as the primary production backend for the missed-call system. The live webhook service needs a persistent Node process and database storage, so Railway, Render, or a VPS is a better fit.

## Vercel Public Website

1. Create a Vercel project.
2. Set the root directory to:

```text
missedcall-pro-site
```

3. Leave build command empty.
4. Deploy.
5. Use the generated Vercel URL as the public MissedCall Pro website.

## Required Environment

```sh
PORT=8787
PUBLIC_BASE_URL=https://your-production-url
ADMIN_TOKEN=choose-a-long-random-token
DRY_RUN=false
VALIDATE_TWILIO_SIGNATURE=true
TWILIO_ACCOUNT_SID=...
TWILIO_AUTH_TOKEN=...
TWILIO_FROM_NUMBER=+44...
```

Keep `DRY_RUN=true` until the full live test passes.

## Railway

1. Create a Railway project from this repo.
2. Set the start command:

```sh
node missed-call-recovery/service/server.js
```

3. Add the environment variables above.
4. Add a persistent volume mounted at:

```text
/app/missed-call-recovery/service/data
```

5. Set `PUBLIC_BASE_URL` to the Railway HTTPS domain.

## Render

1. Create a Web Service.
2. Runtime: Node.
3. Build command:

```sh
npm install
```

4. Start command:

```sh
node missed-call-recovery/service/server.js
```

5. Add a persistent disk mounted to:

```text
/opt/render/project/src/missed-call-recovery/service/data
```

## VPS

1. Install Node 26, nginx, and certbot.
2. Run the service with `systemd` or `pm2`.
3. Put nginx in front with HTTPS.
4. Reverse proxy `/` to `localhost:8787`.
5. Run the backup script daily.

## Docker

```sh
cd /Users/tk/.openclaw/workspace
docker compose -f missed-call-recovery/service/docker-compose.yml up --build
```

## Backups

Manual backup:

```sh
missed-call-recovery/service/scripts/backup.sh
```

Restore:

```sh
missed-call-recovery/service/scripts/restore.sh missed-call-recovery/service/backups/YOUR-BACKUP.sqlite
```

## Monitoring

Minimum acceptable setup:

- Uptime monitor checks `/health` every 1 minute.
- Error log alerts from service logs.
- Daily backup success check.
- Weekly manual review of `/admin/health`.
