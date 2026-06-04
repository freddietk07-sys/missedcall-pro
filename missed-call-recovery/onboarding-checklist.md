# Onboarding Checklist

## Client Details

- Business name:
- Contact person:
- Billing contact:
- Main phone number:
- Website:
- Service areas:
- Services offered:
- Business hours:
- Emergency/out-of-hours process:

## Current Process

- What happens when a call is missed?
- Who receives new enquiries?
- How are quotes tracked?
- When are quotes usually followed up?
- Preferred owner notification method:

## Deployment

- Confirm phone routing requirements.
- Choose routing model:
  - Twilio number becomes the advertised number.
  - Existing number forwards missed/unanswered calls to Twilio.
- Buy or assign Twilio number.
- Open the admin dashboard: `http://localhost:8787/admin`.
- Add the business as a client.
- Open the generated setup page for that business.
- Set `.env` values:
  - `TWILIO_ACCOUNT_SID`
  - `TWILIO_AUTH_TOKEN`
  - `TWILIO_FROM_NUMBER`
- Deploy service to an HTTPS host.
- Configure Twilio voice webhook from the setup page.
- Configure Twilio messaging webhook from the setup page.
- Set `automation.dryRun` to `false` after testing.
- Set `automation.validateTwilioSignature` to `true` for production.
- Configure instant SMS copy.
- Confirm owner notification phone number.
- Configure no-reply follow-up delay.
- Configure quote follow-up reminder delay.
- Test missed call.
- Test customer reply.
- Test owner notification.
- Test no-reply follow-up.
- Test quote reminder.
- Test STOP opt-out.
- Confirm go-live.

## Go-Live

- Send welcome email.
- Confirm support contact.
- Confirm first weekly report date.
- Monitor first 7 days closely.
- Check `/admin/leads` daily for the first week.
- Send weekly report from `/reports/weekly`.
