# MissedCall Pro

Productised missed-call recovery service for UK trades, starting with heating engineers, gas engineers, and boiler installers.

MissedCall Pro helps businesses recover missed calls by automatically texting callers back, capturing lead details, and showing the value recovered.

## Offer

- Standard: £249 setup, £179/month
- Founder: £99 setup, £99 first month, £179/month thereafter

## Positioning

Do not sell AI or software. Sell recovered opportunities, faster response times, less admin, and better lead handling.

## Files

- `crm.csv` - Prospect and client pipeline.
- `outreach-templates.md` - Personalised message frameworks.
- `onboarding-checklist.md` - Client onboarding and deployment checklist.
- `report-template.md` - Weekly client report template.
- `architecture.md` - Real MVP architecture and workflow.
- `service/` - Twilio webhook service for the first paying client.
- `demo/index.html` - Interactive 60-second sales demo.
- `demo/landing.html` - Sendable sales landing page for heating engineers.
- `demo/demo-script.md` - Talk track for recording or live calls.
- `../missedcall-pro-site/` - Public Vercel-ready website for brand/domain/Twilio verification.

## Product Status

The sales demo and video are ready to send.

The first-client backend now exists as a lean MVP in `service/`. It supports missed-call recovery, SMS replies, lead storage, owner notifications, no-reply follow-ups, quote reminders, and weekly reporting.

It is not a full SaaS. Sell it as a done-for-you workflow for one business, configure it manually, and only build more platform features after a client pays.
