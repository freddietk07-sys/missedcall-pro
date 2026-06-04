# MissedCall Pro Service

This is the real first-client MVP behind the demo.

It handles:

- Twilio voice webhooks for forwarded calls
- MissedCall Pro missed-call recovery SMS
- inbound customer replies
- SQLite lead storage
- optional Airtable event sync
- optional Google Sheets sync through an Apps Script webhook
- business owner SMS notifications
- no-reply follow-ups
- quote follow-up reminders
- weekly report output

## Setup

1. Copy `config.example.json` to `config.json`.
2. Set real phone numbers in `config.json`.
3. Add Twilio secrets to `.env` in the workspace root:

```sh
TWILIO_ACCOUNT_SID=...
TWILIO_AUTH_TOKEN=...
TWILIO_FROM_NUMBER=+44...
```

Optional external sync:

```sh
AIRTABLE_ENABLED=true
AIRTABLE_API_KEY=...
AIRTABLE_BASE_ID=...
AIRTABLE_TABLE_NAME=Recovered Leads
GOOGLE_SHEETS_ENABLED=true
GOOGLE_SHEETS_WEBHOOK_URL=https://script.google.com/macros/s/.../exec
```

4. Start the service:

```sh
npm run missed-call-service
```

5. Open the admin dashboard:

```text
http://localhost:8787/admin
```

Use the dashboard to add each business. It creates the setup details you need for that client.

6. Expose it over HTTPS for Twilio, for example with ngrok:

```sh
ngrok http 8787
```

7. Set Twilio webhooks on each assigned Twilio number:

- Voice webhook: `POST https://your-host/twilio/voice`
- Messaging webhook: `POST https://your-host/twilio/sms`

For a real deployment, set `automation.dryRun` to `false` and `automation.validateTwilioSignature` to `true`.

## Useful Endpoints

- `GET /health`
- `GET /admin`
- `GET /admin/clients`
- `POST /admin/clients`
- `GET /admin/leads`
- `POST /admin/leads/:id/quote-sent`
- `POST /cron/run`
- `GET /reports/weekly`

The admin dashboard is an operator backend. For the first paying clients, keep this as a done-for-you operations backend before building a full SaaS dashboard.

## Adding a Business

1. Open `http://localhost:8787/admin`.
2. Enter the business name, service area, owner mobile, forwarding phone, and assigned Twilio number.
3. Submit the form.
4. Open the generated setup page.
5. Configure the Twilio number using the webhook URLs shown.
6. Run the go-live test on that setup page.

The service routes calls and replies to the right business by matching the Twilio `To` number against the stored client record.

## Airtable / Google Sheets

SQLite is the source of truth. Airtable and Google Sheets are optional external logs for easier client ops.

- Airtable sync writes one event row per lead change.
- Google Sheets sync posts the same event payload to an Apps Script webhook.

That keeps the first version simple: no fragile two-way sync, no fake dashboard, and no dependency on client credentials to run the core workflow.
