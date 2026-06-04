# Current Product Architecture

## Purpose

Recover missed inbound enquiries for a trade business without asking the owner to use new software.

The first sellable version is a done-for-you service, not a SaaS platform.

## Runtime Flow

1. Customer calls the Twilio number.
2. Twilio forwards the call to the business owner.
3. If the call is answered, nothing else happens.
4. If the call is missed, busy, or failed, Twilio posts to `/twilio/dial-complete`.
5. The service creates or updates a lead in SQLite.
6. The customer receives the missed-call recovery SMS.
7. If the customer replies, Twilio posts to `/twilio/sms`.
8. The service stores the reply, extracts a postcode when present, and notifies the owner by SMS.
9. If the customer does not reply, the scheduler sends one polite follow-up.
10. If a quote is marked as sent, the scheduler sends the owner a quote follow-up reminder after the configured delay.
11. Weekly reporting is generated from stored lead data.

## Components

- Twilio Voice: call forwarding and missed-call signal.
- Twilio Messaging: outbound recovery texts, inbound replies, owner notifications.
- Node HTTP service: webhooks, admin endpoints, automation runner.
- SQLite: local lead/event store for the first-client MVP.
- Airtable or Google Sheets: optional external event log for client-friendly operations.
- Admin dashboard: add businesses, view recent leads, mark quotes as sent, and copy setup URLs.
- Cron or always-on process: runs follow-ups and quote reminders.
- Manual ops: quote-sent marking and weekly report review.

## Webhooks

- `POST /twilio/voice`
  Returns TwiML to dial the business owner.

- `POST /twilio/dial-complete`
  Receives the result of the forwarded call. Missed/busy/failed calls trigger recovery SMS.

- `POST /twilio/sms`
  Receives customer replies and opt-outs.

## Admin Endpoints

- `GET /admin/leads`
  Lists recent leads.

- `GET /admin`
  Opens the operations dashboard.

- `POST /admin/clients`
  Adds a business/client record.

- `GET /admin/clients/:id/setup`
  Shows Twilio webhook setup instructions for that business.

- `POST /admin/leads/:id/quote-sent`
  Marks a lead as quoted and schedules a quote reminder.

- `GET /reports/weekly`
  Produces a weekly text report.

- `POST /cron/run`
  Runs due follow-ups and quote reminders.

## Current Limits

- The dashboard is operational but intentionally simple.
- Google Sheets and Airtable are one-way optional syncs, not two-way CRMs.
- No email notifications yet.
- No payment or billing automation.
- No hosted deployment is configured in this repo.
- SQLite is fine for the first client, but should be replaced or backed up before scaling.
