# Final QA Report

## End-To-End Simulation

Commands run:

```sh
curl -X POST /admin/clients
curl -X POST /twilio/voice
curl -X POST /twilio/dial-complete?client_id=qa-heating
curl -X POST /twilio/sms
curl /admin/leads
curl /reports/monthly?client_id=qa-heating
node scripts/export-client-report-pdf.js qa-heating <share-token>
missed-call-recovery/service/scripts/backup.sh
```

## Results

- Multi-client routing by Twilio `To` number: passed.
- Missed call recovery flow: passed in dry-run mode.
- Inbound SMS reply capture: passed.
- Postcode extraction: passed.
- Owner notification workflow: passed in dry-run mode.
- Monthly report: passed.
- Client-facing dashboard PDF export: passed.
- SQLite backup: passed.
- Admin dashboard render: passed.

## Remaining Risks

- Needs real Twilio live test before any client is charged.
- Needs production HTTPS host.
- Needs `ADMIN_TOKEN` set before public deployment.
- Needs daily scheduled backups on the host.
- SQLite is acceptable for an initial 20 businesses if backed up, but managed Postgres is the safer next step.

## Next Highest-Impact Improvement

Deploy to Railway or Render with a persistent disk, set `ADMIN_TOKEN`, run a live Twilio test using your own phone, then onboard one friendly pilot client.
