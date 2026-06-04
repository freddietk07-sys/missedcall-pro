const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const serviceDir = __dirname;
const root = path.resolve(serviceDir, "..", "..");
const dataDir = path.join(serviceDir, "data");
const dbPath = path.join(dataDir, "missed-call-recovery.sqlite");

fs.mkdirSync(dataDir, { recursive: true });
loadEnv(path.join(root, ".env"));

const config = loadConfig();
validateEnvironment();
const db = new DatabaseSync(dbPath);
initDb();
migrateDb();
upsertClient(config.client);

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/admin") && !isAdminAuthorized(req, url)) return html(res, 401, page("Unauthorized", "<section><h1>Admin token required</h1><p>Set the token with <code>?token=...</code> or the <code>x-admin-token</code> header.</p></section>"));
    if (req.method === "GET" && url.pathname === "/health") return json(res, 200, { ok: true });
    if (req.method === "POST" && url.pathname === "/twilio/voice") return handleVoice(req, res);
    if (req.method === "POST" && url.pathname === "/twilio/dial-complete") return handleDialComplete(req, res);
    if (req.method === "POST" && url.pathname === "/twilio/sms") return handleInboundSms(req, res);
    if (req.method === "POST" && url.pathname === "/cron/run") return handleCron(res);
    if (req.method === "GET" && url.pathname === "/admin") return handleAdminDashboard(res);
    if (req.method === "GET" && url.pathname === "/admin/clients") return handleClients(res);
    if (req.method === "POST" && url.pathname === "/admin/clients") return handleCreateClient(req, res);
    if (req.method === "GET" && url.pathname === "/admin/leads") return handleLeads(res);
    if (req.method === "GET" && url.pathname === "/reports/weekly") return handleWeeklyReport(res);
    if (req.method === "GET" && url.pathname === "/reports/monthly") return handleMonthlyReport(url, res);
    if (req.method === "GET" && url.pathname === "/admin/health") return handleHealthPage(res);

    const clientPortalMatch = url.pathname.match(/^\/client\/([^/]+)$/);
    if (req.method === "GET" && clientPortalMatch) return handleClientPortal(clientPortalMatch[1], url, res);

    const clientProfileMatch = url.pathname.match(/^\/admin\/clients\/([^/]+)$/);
    if (req.method === "GET" && clientProfileMatch) return handleClientProfile(clientProfileMatch[1], res);
    if (req.method === "POST" && clientProfileMatch) return handleUpdateClient(clientProfileMatch[1], req, res);

    const clientArchiveMatch = url.pathname.match(/^\/admin\/clients\/([^/]+)\/archive$/);
    if (req.method === "POST" && clientArchiveMatch) return handleArchiveClient(clientArchiveMatch[1], req, res);

    const clientDeleteMatch = url.pathname.match(/^\/admin\/clients\/([^/]+)\/delete$/);
    if (req.method === "POST" && clientDeleteMatch) return handleDeleteClient(clientDeleteMatch[1], req, res);

    const setupMatch = url.pathname.match(/^\/admin\/clients\/([^/]+)\/setup$/);
    if (req.method === "GET" && setupMatch) return handleClientSetup(setupMatch[1], res);

    const onboardingMatch = url.pathname.match(/^\/admin\/clients\/([^/]+)\/onboarding$/);
    if (req.method === "GET" && onboardingMatch) return handleOnboardingWizard(onboardingMatch[1], res);
    if (req.method === "POST" && onboardingMatch) return handleOnboardingUpdate(onboardingMatch[1], req, res);

    const quoteMatch = url.pathname.match(/^\/admin\/leads\/([^/]+)\/quote-sent$/);
    if (req.method === "POST" && quoteMatch) return handleQuoteSent(quoteMatch[1], req, res);

    return json(res, 404, { error: "not_found" });
  } catch (error) {
    console.error(error);
    return json(res, 500, { error: "server_error", message: error.message });
  }
});

server.listen(config.server.port, () => {
  console.log(`MissedCall Pro service listening on http://localhost:${config.server.port}`);
  console.log(`Database: ${dbPath}`);
  console.log(config.automation.dryRun ? "DRY RUN: Twilio SMS calls will be logged, not sent." : "LIVE MODE: Twilio SMS calls enabled.");
});

setInterval(() => runDueAutomations(), 60 * 1000).unref();

function loadEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
}

function loadConfig() {
  const configPath = process.env.MJR_CONFIG || path.join(serviceDir, "config.json");
  const fallbackPath = path.join(serviceDir, "config.example.json");
  const loaded = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, "utf8")) : JSON.parse(fs.readFileSync(fallbackPath, "utf8"));
  loaded.server ||= {};
  loaded.automation ||= {};
  loaded.messages ||= {};
  loaded.client ||= {};
  loaded.server.port = Number(process.env.PORT || loaded.server.port || 8787);
  loaded.server.publicBaseUrl = process.env.PUBLIC_BASE_URL || loaded.server.publicBaseUrl || "";
  loaded.automation.followupDelayMinutes = Number(process.env.FOLLOWUP_DELAY_MINUTES || loaded.automation.followupDelayMinutes || 20);
  loaded.automation.quoteReminderHours = Number(process.env.QUOTE_REMINDER_HOURS || loaded.automation.quoteReminderHours || 48);
  loaded.automation.dryRun = parseBool(process.env.DRY_RUN, loaded.automation.dryRun !== false);
  loaded.automation.validateTwilioSignature = parseBool(process.env.VALIDATE_TWILIO_SIGNATURE, loaded.automation.validateTwilioSignature === true);
  loaded.integrations ||= {};
  loaded.integrations.airtable ||= {};
  loaded.integrations.googleSheets ||= {};
  loaded.integrations.airtable.enabled = parseBool(process.env.AIRTABLE_ENABLED, loaded.integrations.airtable.enabled === true);
  loaded.integrations.airtable.baseId = process.env.AIRTABLE_BASE_ID || loaded.integrations.airtable.baseId || "";
  loaded.integrations.airtable.tableName = process.env.AIRTABLE_TABLE_NAME || loaded.integrations.airtable.tableName || "Recovered Leads";
  loaded.integrations.googleSheets.enabled = parseBool(process.env.GOOGLE_SHEETS_ENABLED, loaded.integrations.googleSheets.enabled === true);
  loaded.integrations.googleSheets.webhookUrl = process.env.GOOGLE_SHEETS_WEBHOOK_URL || loaded.integrations.googleSheets.webhookUrl || "";
  loaded.client.ownerPhone = process.env.OWNER_PHONE || loaded.client.ownerPhone;
  loaded.client.forwardingPhone = process.env.FORWARDING_PHONE || loaded.client.forwardingPhone;
  loaded.client.twilioNumber = process.env.TWILIO_FROM_NUMBER || loaded.client.twilioNumber;
  return loaded;
}

function parseBool(value, fallback) {
  if (value === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

function validateEnvironment() {
  const issues = [];
  if (!config.automation.dryRun) {
    if (!process.env.TWILIO_ACCOUNT_SID) issues.push("TWILIO_ACCOUNT_SID is required when dryRun is false");
    if (!process.env.TWILIO_AUTH_TOKEN) issues.push("TWILIO_AUTH_TOKEN is required when dryRun is false");
    if (!process.env.TWILIO_FROM_NUMBER && !config.client.twilioNumber) issues.push("TWILIO_FROM_NUMBER or a client Twilio number is required when dryRun is false");
    if (!config.server.publicBaseUrl || config.server.publicBaseUrl.includes("example")) issues.push("PUBLIC_BASE_URL must be set to the production HTTPS URL when dryRun is false");
  }
  if (issues.length) throw new Error(`Environment validation failed:\n- ${issues.join("\n- ")}`);
}

function isAdminAuthorized(req, url) {
  const token = process.env.ADMIN_TOKEN;
  if (!token) return true;
  return url.searchParams.get("token") === token || req.headers["x-admin-token"] === token;
}

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS clients (
      id TEXT PRIMARY KEY,
      business_name TEXT NOT NULL,
      owner_name TEXT,
      owner_phone TEXT NOT NULL,
      forwarding_phone TEXT NOT NULL,
      twilio_number TEXT,
      service_area TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS leads (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      call_sid TEXT,
      status TEXT NOT NULL,
      issue TEXT,
      postcode TEXT,
      first_call_at TEXT NOT NULL,
      recovery_sms_sent_at TEXT,
      customer_reply_at TEXT,
      owner_notified_at TEXT,
      followup_due_at TEXT,
      followup_sent_at TEXT,
      quote_sent_at TEXT,
      quote_reminder_due_at TEXT,
      quote_reminder_sent_at TEXT,
      opted_out_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id TEXT,
      type TEXT NOT NULL,
      body TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

function migrateDb() {
  ensureColumn("clients", "status", "TEXT NOT NULL DEFAULT 'setup'");
  ensureColumn("clients", "setup_status", "TEXT NOT NULL DEFAULT 'draft'");
  ensureColumn("clients", "estimated_job_value", "INTEGER NOT NULL DEFAULT 750");
  ensureColumn("clients", "recovery_rate_goal", "REAL NOT NULL DEFAULT 0.4");
  ensureColumn("clients", "share_token", "TEXT");
  ensureColumn("clients", "twilio_verified_at", "TEXT");
  ensureColumn("clients", "test_call_verified_at", "TEXT");
  ensureColumn("clients", "sms_verified_at", "TEXT");
  ensureColumn("clients", "go_live_at", "TEXT");
  ensureColumn("clients", "archived_at", "TEXT");
  ensureColumn("clients", "deleted_at", "TEXT");
  ensureColumn("clients", "updated_at", "TEXT");
  ensureColumn("leads", "estimated_value", "INTEGER");
  ensureColumn("events", "client_id", "TEXT");
  for (const client of db.prepare("SELECT id FROM clients WHERE share_token IS NULL OR share_token = ''").all()) {
    db.prepare("UPDATE clients SET share_token = ? WHERE id = ?").run(crypto.randomBytes(16).toString("hex"), client.id);
  }
}

function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name);
  if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

function upsertClient(client) {
  const id = slug(client.id || client.businessName || client.business_name || "default");
  db.prepare(`
    INSERT INTO clients (id, business_name, owner_name, owner_phone, forwarding_phone, twilio_number, service_area, estimated_job_value, recovery_rate_goal, share_token)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      business_name = excluded.business_name,
      owner_name = excluded.owner_name,
      owner_phone = excluded.owner_phone,
      forwarding_phone = excluded.forwarding_phone,
      twilio_number = excluded.twilio_number,
      service_area = excluded.service_area,
      estimated_job_value = excluded.estimated_job_value,
      recovery_rate_goal = excluded.recovery_rate_goal,
      share_token = COALESCE(clients.share_token, excluded.share_token),
      updated_at = CURRENT_TIMESTAMP
  `).run(
    id,
    client.businessName || client.business_name || "Client",
    client.ownerName || client.owner_name || "",
    client.ownerPhone || client.owner_phone,
    client.forwardingPhone || client.forwarding_phone,
    client.twilioNumber || client.twilio_number || process.env.TWILIO_FROM_NUMBER || "",
    client.serviceArea || client.service_area || "",
    Number(client.estimatedJobValue || client.estimated_job_value || 750),
    Number(client.recoveryRateGoal || client.recovery_rate_goal || 0.4),
    client.shareToken || client.share_token || crypto.randomBytes(16).toString("hex"),
  );
  return getClientById(id);
}

function resolveClient(params = {}, req = null) {
  if (req) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const clientId = url.searchParams.get("client_id");
    if (clientId) {
      const byId = getClientById(clientId);
      if (byId) return byId;
    }
  }
  const twilioNumber = normalizePhone(params.To || params.Called || params.CalledVia || "");
  const byNumber = twilioNumber ? db.prepare("SELECT * FROM clients WHERE twilio_number = ? LIMIT 1").get(twilioNumber) : null;
  if (byNumber) return byNumber;
  return getClientById(config.client.id || "default");
}

function getClientById(id) {
  return db.prepare("SELECT * FROM clients WHERE id = ?").get(id) || db.prepare("SELECT * FROM clients ORDER BY created_at LIMIT 1").get();
}

function listClients() {
  return db.prepare(`
    SELECT clients.*,
      COUNT(leads.id) AS lead_count,
      SUM(CASE WHEN leads.customer_reply_at IS NOT NULL THEN 1 ELSE 0 END) AS reply_count,
      SUM(CASE WHEN leads.recovery_sms_sent_at IS NOT NULL THEN 1 ELSE 0 END) AS missed_count,
      SUM(CASE WHEN leads.customer_reply_at IS NOT NULL THEN clients.estimated_job_value ELSE 0 END) AS estimated_recovered
    FROM clients
    LEFT JOIN leads ON leads.client_id = clients.id
    WHERE clients.deleted_at IS NULL
    GROUP BY clients.id
    ORDER BY clients.created_at DESC
  `).all();
}

function getClientStats(clientId = null) {
  const filter = clientId ? "WHERE leads.client_id = ?" : "";
  const args = clientId ? [clientId] : [];
  return db.prepare(`
    SELECT
      COUNT(*) AS total_leads,
      SUM(CASE WHEN recovery_sms_sent_at IS NOT NULL THEN 1 ELSE 0 END) AS missed_calls,
      SUM(CASE WHEN customer_reply_at IS NOT NULL THEN 1 ELSE 0 END) AS replies,
      SUM(CASE WHEN followup_sent_at IS NOT NULL THEN 1 ELSE 0 END) AS followups,
      SUM(CASE WHEN owner_notified_at IS NOT NULL THEN 1 ELSE 0 END) AS owner_notifications,
      SUM(CASE WHEN quote_reminder_sent_at IS NOT NULL THEN 1 ELSE 0 END) AS quote_reminders,
      SUM(CASE WHEN customer_reply_at IS NOT NULL THEN COALESCE(clients.estimated_job_value, 750) ELSE 0 END) AS estimated_recovered
    FROM leads
    LEFT JOIN clients ON clients.id = leads.client_id
    ${filter}
  `).get(...args);
}

function normalizePhone(value) {
  return String(value || "").replace(/\s+/g, "");
}

function slug(value) {
  const cleaned = String(value || "client").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return cleaned || crypto.randomUUID();
}

async function handleVoice(req, res) {
  const params = await readForm(req);
  if (!isValidTwilioRequest(req, params)) return xml(res, 403, "<Response><Reject /></Response>");
  const client = resolveClient(params);
  logEvent(null, "voice_call_started", JSON.stringify(params));
  return xml(res, 200, `<Response><Dial timeout="20" action="/twilio/dial-complete?client_id=${encodeURIComponent(client.id)}" method="POST"><Number>${escapeXml(client.forwarding_phone)}</Number></Dial></Response>`);
}

async function handleDialComplete(req, res) {
  const params = await readForm(req);
  if (!isValidTwilioRequest(req, params)) return xml(res, 403, "<Response />");
  const client = resolveClient(params, req);
  const status = params.DialCallStatus || params.CallStatus;
  if (status === "completed" || status === "answered") {
    logEvent(null, "call_answered", JSON.stringify(params));
    return xml(res, 200, "<Response />");
  }
  await recoverMissedCall(client, params.From, params.CallSid, status || "missed");
  return xml(res, 200, "<Response />");
}

async function handleInboundSms(req, res) {
  const params = await readForm(req);
  if (!isValidTwilioRequest(req, params)) return xml(res, 403, "<Response />");
  const client = resolveClient(params);
  const from = params.From;
  const body = (params.Body || "").trim();
  const lead = findOrCreateLead(client, from, null, "customer_replied");
  logEvent(lead.id, "sms_received", body);

  if (/^\s*(stop|unsubscribe|cancel|end|quit)\s*$/i.test(body)) {
    db.prepare("UPDATE leads SET opted_out_at = CURRENT_TIMESTAMP, status = 'opted_out', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(lead.id);
    return xml(res, 200, "<Response><Message>You are opted out and will not receive further messages.</Message></Response>");
  }

  const parsed = parseLeadMessage(body);
  db.prepare(`
    UPDATE leads
    SET status = 'customer_replied',
        issue = COALESCE(?, issue),
        postcode = COALESCE(?, postcode),
        customer_reply_at = COALESCE(customer_reply_at, CURRENT_TIMESTAMP),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(parsed.issue, parsed.postcode, lead.id);

  await syncExternalLead("customer_replied", getLead(lead.id));
  await notifyOwner(client, lead.id, body, parsed.postcode);
  return xml(res, 200, `<Response><Message>${escapeXml(config.messages.customerAck)}</Message></Response>`);
}

async function recoverMissedCall(client, customerPhone, callSid, missedStatus) {
  if (!customerPhone) return;
  const lead = findOrCreateLead(client, customerPhone, callSid, "missed_call");
  logEvent(lead.id, "missed_call_detected", missedStatus);
  if (!lead.recovery_sms_sent_at && !lead.opted_out_at) {
    await sendSms(customerPhone, config.messages.instantSms, client.twilio_number);
    const followupDueAt = new Date(Date.now() + config.automation.followupDelayMinutes * 60 * 1000).toISOString();
    db.prepare(`
      UPDATE leads
      SET status = 'recovery_sms_sent',
          recovery_sms_sent_at = CURRENT_TIMESTAMP,
          followup_due_at = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(followupDueAt, lead.id);
    logEvent(lead.id, "recovery_sms_sent", config.messages.instantSms);
    await syncExternalLead("recovery_sms_sent", getLead(lead.id));
  }
}

function findOrCreateLead(client, customerPhone, callSid, status) {
  const existing = db.prepare(`
    SELECT * FROM leads
    WHERE customer_phone = ?
      AND client_id = ?
      AND status NOT IN ('closed', 'opted_out')
    ORDER BY created_at DESC
    LIMIT 1
  `).get(customerPhone, client.id);
  if (existing) return existing;

  const id = crypto.randomUUID();
  db.prepare(`
    INSERT INTO leads (id, client_id, customer_phone, call_sid, status, first_call_at)
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `).run(id, client.id, customerPhone, callSid, status);
  return db.prepare("SELECT * FROM leads WHERE id = ?").get(id);
}

async function notifyOwner(client, leadId, customerMessage, postcode) {
  const lead = db.prepare("SELECT * FROM leads WHERE id = ?").get(leadId);
  if (!lead || lead.owner_notified_at) return;
  const body = template(config.messages.ownerLeadNotification, {
    businessName: client.business_name,
    customerPhone: lead.customer_phone,
    message: customerMessage,
    postcode: postcode || lead.postcode || "unknown",
  });
  await sendSms(client.owner_phone, body, client.twilio_number);
  db.prepare("UPDATE leads SET owner_notified_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(leadId);
  logEvent(leadId, "owner_notified", body);
  await syncExternalLead("owner_notified", getLead(leadId));
}

async function runDueAutomations() {
  const followups = db.prepare(`
    SELECT * FROM leads
    WHERE followup_due_at IS NOT NULL
      AND followup_sent_at IS NULL
      AND customer_reply_at IS NULL
      AND opted_out_at IS NULL
      AND datetime(followup_due_at) <= datetime('now')
  `).all();

  for (const lead of followups) {
    const client = getClientById(lead.client_id);
    await sendSms(lead.customer_phone, config.messages.noReplyFollowup, client.twilio_number);
    db.prepare("UPDATE leads SET followup_sent_at = CURRENT_TIMESTAMP, status = 'followup_sent', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(lead.id);
    logEvent(lead.id, "followup_sent", config.messages.noReplyFollowup);
    await syncExternalLead("followup_sent", getLead(lead.id));
  }

  const quoteReminders = db.prepare(`
    SELECT * FROM leads
    WHERE quote_reminder_due_at IS NOT NULL
      AND quote_reminder_sent_at IS NULL
      AND opted_out_at IS NULL
      AND datetime(quote_reminder_due_at) <= datetime('now')
  `).all();

  for (const lead of quoteReminders) {
    const client = getClientById(lead.client_id);
    const body = template(config.messages.ownerQuoteReminder, {
      businessName: client.business_name,
      customerPhone: lead.customer_phone,
      hours: config.automation.quoteReminderHours,
    });
    await sendSms(client.owner_phone, body, client.twilio_number);
    db.prepare("UPDATE leads SET quote_reminder_sent_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(lead.id);
    logEvent(lead.id, "quote_reminder_sent", body);
    await syncExternalLead("quote_reminder_sent", getLead(lead.id));
  }
}

async function handleCron(res) {
  await runDueAutomations();
  return json(res, 200, { ok: true });
}

function handleLeads(res) {
  const leads = db.prepare(`
    SELECT leads.*, clients.business_name
    FROM leads
    LEFT JOIN clients ON clients.id = leads.client_id
    ORDER BY leads.created_at DESC
    LIMIT 100
  `).all();
  return json(res, 200, { leads });
}

function handleClients(res) {
  return json(res, 200, { clients: listClients() });
}

async function handleCreateClient(req, res) {
  const form = await readForm(req);
  const client = upsertClient({
    id: form.id || form.businessName,
    businessName: form.businessName,
    ownerName: form.ownerName,
    ownerPhone: normalizePhone(form.ownerPhone),
    forwardingPhone: normalizePhone(form.forwardingPhone),
    twilioNumber: normalizePhone(form.twilioNumber),
    serviceArea: form.serviceArea,
    estimatedJobValue: form.estimatedJobValue,
    recoveryRateGoal: form.recoveryRateGoal,
  });
  if ((req.headers.accept || "").includes("application/json")) return json(res, 201, { client });
  res.writeHead(303, { location: `/admin/clients/${encodeURIComponent(client.id)}/setup` });
  res.end();
}

function handleClientSetup(clientId, res) {
  const client = getClientById(clientId);
  if (!client) return html(res, 404, "<h1>Client not found</h1>");
  const base = config.server.publicBaseUrl && !config.server.publicBaseUrl.includes("example")
    ? config.server.publicBaseUrl
    : "https://YOUR-PUBLIC-URL";
  return html(res, 200, page("Client Setup", `
    <section>
      <h1>${escapeHtml(client.business_name)}</h1>
      <p class="muted">Use this when configuring the Twilio number for this business.</p>
      <div class="grid">
        <div class="card"><span>Twilio number</span><strong>${escapeHtml(client.twilio_number || "Not set")}</strong></div>
        <div class="card"><span>Forward calls to</span><strong>${escapeHtml(client.forwarding_phone)}</strong></div>
        <div class="card"><span>Owner notifications</span><strong>${escapeHtml(client.owner_phone)}</strong></div>
      </div>
      <h2>Twilio Webhooks</h2>
      <label>Voice webhook</label>
      <code>POST ${base}/twilio/voice</code>
      <label>Messaging webhook</label>
      <code>POST ${base}/twilio/sms</code>
      <h2>Go-Live Test</h2>
      <ol>
        <li>Call the Twilio number and let it ring out.</li>
        <li>Check that the customer phone receives the recovery SMS.</li>
        <li>Reply with a test job and postcode.</li>
        <li>Check that the owner phone receives the lead summary.</li>
        <li>Open <a href="/admin">the dashboard</a> and confirm the lead is logged.</li>
      </ol>
    </section>
  `));
}

function handleClientProfile(clientId, res) {
  const client = getClientById(clientId);
  if (!client || client.deleted_at) return html(res, 404, page("Not Found", "<section><h1>Client not found</h1></section>"));
  const stats = getClientStats(client.id);
  const events = db.prepare(`
    SELECT events.*
    FROM events
    LEFT JOIN leads ON leads.id = events.lead_id
    WHERE leads.client_id = ? OR events.client_id = ?
    ORDER BY events.created_at DESC
    LIMIT 40
  `).all(client.id, client.id);
  const leads = db.prepare("SELECT * FROM leads WHERE client_id = ? ORDER BY created_at DESC LIMIT 20").all(client.id);

  return html(res, 200, page(client.business_name, `
    <section class="hero">
      <div>
        <h1>${escapeHtml(client.business_name)}</h1>
        <p class="muted">${escapeHtml(client.service_area || "")} · ${escapeHtml(client.status || "setup")}</p>
      </div>
      <a class="button" href="/admin/clients/${encodeURIComponent(client.id)}/onboarding">Onboarding</a>
    </section>

    <section>
      <h2>Performance</h2>
      <div class="grid">
        <div class="card"><span>Missed calls recovered</span><strong>${stats.missed_calls || 0}</strong></div>
        <div class="card"><span>Customer replies</span><strong>${stats.replies || 0}</strong></div>
        <div class="card"><span>Estimated value</span><strong>&pound;${stats.estimated_recovered || 0}</strong></div>
      </div>
    </section>

    <section>
      <h2>Client Details</h2>
      <form method="post" action="/admin/clients/${encodeURIComponent(client.id)}" class="form">
        <input name="businessName" value="${escapeHtml(client.business_name)}" required>
        <input name="serviceArea" value="${escapeHtml(client.service_area || "")}">
        <input name="ownerName" value="${escapeHtml(client.owner_name || "")}">
        <input name="ownerPhone" value="${escapeHtml(client.owner_phone)}" required>
        <input name="forwardingPhone" value="${escapeHtml(client.forwarding_phone)}" required>
        <input name="twilioNumber" value="${escapeHtml(client.twilio_number || "")}" required>
        <input name="estimatedJobValue" value="${escapeHtml(client.estimated_job_value || 750)}">
        <input name="recoveryRateGoal" value="${escapeHtml(client.recovery_rate_goal || 0.4)}">
        <button type="submit">Save changes</button>
      </form>
      <form method="post" action="/admin/clients/${encodeURIComponent(client.id)}/archive" class="inline-form"><button type="submit">Archive client</button></form>
      <form method="post" action="/admin/clients/${encodeURIComponent(client.id)}/delete" class="inline-form"><button class="danger" type="submit">Delete safely</button></form>
    </section>

    <section>
      <h2>Recent Leads</h2>
      <div class="table">
        ${leads.map((lead) => `<div class="row"><strong>${escapeHtml(lead.customer_phone)}</strong><span>${escapeHtml(lead.status)}</span><span>${escapeHtml(lead.postcode || "")}</span><span>${escapeHtml(lead.created_at)}</span><span></span></div>`).join("") || `<p class="muted">No leads yet.</p>`}
      </div>
    </section>

    <section>
      <h2>Activity History</h2>
      <div class="table">
        ${events.map((event) => `<div class="row"><strong>${escapeHtml(event.type)}</strong><span>${escapeHtml(event.created_at)}</span><span>${escapeHtml(event.body || "")}</span><span></span><span></span></div>`).join("") || `<p class="muted">No activity yet.</p>`}
      </div>
    </section>
  `));
}

async function handleUpdateClient(clientId, req, res) {
  const form = await readForm(req);
  upsertClient({
    id: clientId,
    businessName: form.businessName,
    ownerName: form.ownerName,
    ownerPhone: normalizePhone(form.ownerPhone),
    forwardingPhone: normalizePhone(form.forwardingPhone),
    twilioNumber: normalizePhone(form.twilioNumber),
    serviceArea: form.serviceArea,
    estimatedJobValue: form.estimatedJobValue,
    recoveryRateGoal: form.recoveryRateGoal,
  });
  res.writeHead(303, { location: `/admin/clients/${encodeURIComponent(clientId)}` });
  res.end();
}

function handleArchiveClient(clientId, req, res) {
  db.prepare("UPDATE clients SET status = 'archived', archived_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(clientId);
  res.writeHead(303, { location: "/admin" });
  res.end();
}

function handleDeleteClient(clientId, req, res) {
  db.prepare("UPDATE clients SET status = 'deleted', deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(clientId);
  res.writeHead(303, { location: "/admin" });
  res.end();
}

function handleOnboardingWizard(clientId, res) {
  const client = getClientById(clientId);
  if (!client || client.deleted_at) return html(res, 404, page("Not Found", "<section><h1>Client not found</h1></section>"));
  return html(res, 200, page("Onboarding", `
    <section>
      <h1>Onboarding: ${escapeHtml(client.business_name)}</h1>
      <p class="muted">Goal: get a new client live in under 10 minutes.</p>
      <form method="post" action="/admin/clients/${encodeURIComponent(client.id)}/onboarding" class="checklist">
        ${checkbox("twilio_verified_at", "Twilio number assigned and webhooks saved", client.twilio_verified_at)}
        ${checkbox("test_call_verified_at", "Missed-call test completed", client.test_call_verified_at)}
        ${checkbox("sms_verified_at", "Customer reply and owner SMS verified", client.sms_verified_at)}
        ${checkbox("go_live_at", "Client approved for go-live", client.go_live_at)}
        <button type="submit">Update onboarding</button>
      </form>
      <h2>Setup Report</h2>
      <code>Client: ${escapeHtml(client.business_name)}
Twilio number: ${escapeHtml(client.twilio_number || "Not set")}
Owner phone: ${escapeHtml(client.owner_phone)}
Forwarding phone: ${escapeHtml(client.forwarding_phone)}
Status: ${escapeHtml(client.go_live_at ? "Ready / live" : "Setup in progress")}
Client dashboard: /client/${escapeHtml(client.id)}?token=${escapeHtml(client.share_token || "")}</code>
    </section>
  `));
}

async function handleOnboardingUpdate(clientId, req, res) {
  const form = await readForm(req);
  for (const field of ["twilio_verified_at", "test_call_verified_at", "sms_verified_at", "go_live_at"]) {
    db.prepare(`UPDATE clients SET ${field} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(form[field] ? new Date().toISOString() : null, clientId);
  }
  const status = form.go_live_at ? "live" : "setup";
  db.prepare("UPDATE clients SET status = ?, setup_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(status, status, clientId);
  res.writeHead(303, { location: `/admin/clients/${encodeURIComponent(clientId)}/onboarding` });
  res.end();
}

function handleHealthPage(res) {
  const dbOk = db.prepare("SELECT 1 AS ok").get().ok === 1;
  const clients = db.prepare("SELECT COUNT(*) AS count FROM clients WHERE deleted_at IS NULL").get().count;
  const dryRun = config.automation.dryRun;
  return html(res, 200, page("Health", `
    <section>
      <h1>Service Health</h1>
      <div class="grid">
        <div class="card"><span>Database</span><strong>${dbOk ? "OK" : "Problem"}</strong></div>
        <div class="card"><span>SMS mode</span><strong>${dryRun ? "Dry run" : "Live"}</strong></div>
        <div class="card"><span>Active clients</span><strong>${clients}</strong></div>
      </div>
    </section>
  `));
}

function handleAdminDashboard(res) {
  const clients = listClients();
  const stats = getClientStats();
  const conversion = stats.missed_calls ? Math.round((stats.replies || 0) / stats.missed_calls * 100) : 0;
  const leads = db.prepare(`
    SELECT leads.*, clients.business_name
    FROM leads
    LEFT JOIN clients ON clients.id = leads.client_id
    ORDER BY leads.created_at DESC
    LIMIT 25
  `).all();

  return html(res, 200, page("MissedCall Pro Admin", `
    <section class="hero">
      <div>
        <h1>MissedCall Pro</h1>
        <p class="muted">Add businesses, check recovered leads, and prove ROI.</p>
      </div>
      <div class="status ${config.automation.dryRun ? "warn" : "live"}">${config.automation.dryRun ? "Dry run" : "Live SMS"}</div>
    </section>

    <section>
      <h2>Business Overview</h2>
      <div class="grid">
        <div class="card"><span>Total clients</span><strong>${clients.length}</strong></div>
        <div class="card"><span>Missed calls recovered</span><strong>${stats.missed_calls || 0}</strong></div>
        <div class="card"><span>SMS/workflow actions</span><strong>${(stats.missed_calls || 0) + (stats.followups || 0) + (stats.owner_notifications || 0) + (stats.quote_reminders || 0)}</strong></div>
        <div class="card"><span>Estimated revenue recovered</span><strong>&pound;${stats.estimated_recovered || 0}</strong></div>
        <div class="card"><span>Conversion rate</span><strong>${conversion}%</strong></div>
        <div class="card"><span>Health</span><strong><a href="/admin/health">View</a></strong></div>
      </div>
    </section>

    <section>
      <h2>Add a Business</h2>
      <form method="post" action="/admin/clients" class="form">
        <input name="businessName" placeholder="Business name" required>
        <input name="serviceArea" placeholder="Service area">
        <input name="ownerName" placeholder="Owner name">
        <input name="ownerPhone" placeholder="Owner mobile, e.g. +447..." required>
        <input name="forwardingPhone" placeholder="Number to ring first, e.g. +447..." required>
        <input name="twilioNumber" placeholder="Assigned Twilio number, e.g. +447..." required>
        <input name="estimatedJobValue" placeholder="Avg job value, e.g. 750">
        <input name="recoveryRateGoal" placeholder="Reply goal, e.g. 0.4">
        <button type="submit">Create setup page</button>
      </form>
    </section>

    <section>
      <h2>Businesses</h2>
      <div class="table">
        ${clients.map((client) => `
          <div class="row">
            <strong>${escapeHtml(client.business_name)}</strong>
            <span>${escapeHtml(client.service_area || "")}</span>
            <span>${escapeHtml(client.twilio_number || "")}</span>
            <span>${client.lead_count || 0} leads · &pound;${client.estimated_recovered || 0}</span>
            <a href="/admin/clients/${encodeURIComponent(client.id)}">Profile</a>
          </div>
        `).join("") || `<p class="muted">No businesses yet.</p>`}
      </div>
    </section>

    <section>
      <h2>Recent Leads</h2>
      <div class="table">
        ${leads.map((lead) => `
          <div class="row">
            <strong>${escapeHtml(lead.customer_phone)}</strong>
            <span>${escapeHtml(lead.business_name || lead.client_id)}</span>
            <span>${escapeHtml(lead.status)}</span>
            <span>${escapeHtml(lead.postcode || "")}</span>
            <form method="post" action="/admin/leads/${encodeURIComponent(lead.id)}/quote-sent"><button type="submit">Quote sent</button></form>
          </div>
        `).join("") || `<p class="muted">No leads yet.</p>`}
      </div>
    </section>
  `));
}

function handleQuoteSent(leadId, reqOrRes, maybeRes) {
  const req = maybeRes ? reqOrRes : null;
  const res = maybeRes || reqOrRes;
  const dueAt = new Date(Date.now() + config.automation.quoteReminderHours * 60 * 60 * 1000).toISOString();
  const result = db.prepare(`
    UPDATE leads
    SET quote_sent_at = CURRENT_TIMESTAMP,
        quote_reminder_due_at = ?,
        status = 'quote_sent',
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(dueAt, leadId);
  if (result.changes === 0) return json(res, 404, { error: "lead_not_found" });
  logEvent(leadId, "quote_sent", `Reminder due at ${dueAt}`);
  syncExternalLead("quote_sent", getLead(leadId)).catch((error) => console.error(error));
  if (req && !(req.headers.accept || "").includes("application/json")) {
    res.writeHead(303, { location: "/admin" });
    res.end();
    return;
  }
  return json(res, 200, { ok: true, quoteReminderDueAt: dueAt });
}

function handleWeeklyReport(res) {
  const rows = db.prepare(`
    SELECT
      clients.business_name,
      COUNT(*) AS missed_calls,
      SUM(CASE WHEN customer_reply_at IS NOT NULL THEN 1 ELSE 0 END) AS customer_replies,
      SUM(CASE WHEN owner_notified_at IS NOT NULL THEN 1 ELSE 0 END) AS owner_notifications,
      SUM(CASE WHEN followup_sent_at IS NOT NULL THEN 1 ELSE 0 END) AS followups_sent,
      SUM(CASE WHEN quote_reminder_sent_at IS NOT NULL THEN 1 ELSE 0 END) AS quote_reminders_sent
    FROM leads
    LEFT JOIN clients ON clients.id = leads.client_id
    WHERE datetime(leads.created_at) >= datetime('now', '-7 days')
    GROUP BY leads.client_id
    ORDER BY clients.business_name
  `).all();
  const report = rows.length ? rows.map((row) => [
    `Weekly Client Report - ${row.business_name}`,
    "",
    `Missed calls captured: ${row.missed_calls || 0}`,
    `Customer replies: ${row.customer_replies || 0}`,
    `New leads logged: ${row.customer_replies || 0}`,
    `Owner notifications sent: ${row.owner_notifications || 0}`,
    `No-reply follow-ups sent: ${row.followups_sent || 0}`,
    `Quote reminders sent: ${row.quote_reminders_sent || 0}`,
  ].join("\n")).join("\n\n---\n\n") : "No leads in the last 7 days.";
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
  res.end(report);
}

function handleMonthlyReport(url, res) {
  const clientId = url.searchParams.get("client_id");
  const stats = getClientStats(clientId);
  const client = clientId ? getClientById(clientId) : null;
  const title = client ? client.business_name : "All Clients";
  const report = [
    `Monthly Performance Report - ${title}`,
    "",
    `Missed calls captured: ${stats.missed_calls || 0}`,
    `Customer replies: ${stats.replies || 0}`,
    `Estimated revenue recovered: £${stats.estimated_recovered || 0}`,
    `Owner notifications sent: ${stats.owner_notifications || 0}`,
    `No-reply follow-ups sent: ${stats.followups || 0}`,
    `Quote reminders sent: ${stats.quote_reminders || 0}`,
    "",
    "Suggested client note:",
    "This report estimates value from recovered replies. Actual revenue depends on which jobs are quoted and won.",
  ].join("\n");
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
  res.end(report);
}

function handleClientPortal(clientId, url, res) {
  const client = getClientById(clientId);
  if (!client || !client.share_token || url.searchParams.get("token") !== client.share_token) {
    return html(res, 403, page("Forbidden", "<section><h1>Invalid client dashboard link</h1></section>"));
  }
  const stats = getClientStats(client.id);
  const conversion = stats.missed_calls ? Math.round((stats.replies || 0) / stats.missed_calls * 100) : 0;
  return html(res, 200, page(`${client.business_name} Report`, `
    <section class="hero">
      <div>
        <h1>${escapeHtml(client.business_name)}</h1>
        <p class="muted">Missed-call recovery performance</p>
      </div>
      <div class="status live">Client view</div>
    </section>
    <section>
      <h2>Recovered Value</h2>
      <div class="grid">
        <div class="card"><span>Missed calls captured</span><strong>${stats.missed_calls || 0}</strong></div>
        <div class="card"><span>Customer replies</span><strong>${stats.replies || 0}</strong></div>
        <div class="card"><span>Conversion rate</span><strong>${conversion}%</strong></div>
        <div class="card"><span>Estimated revenue recovered</span><strong>&pound;${stats.estimated_recovered || 0}</strong></div>
      </div>
      <p class="muted">Estimated revenue is based on the average job value configured for this business.</p>
    </section>
  `));
}

async function sendSms(to, body, fromNumber) {
  if (config.automation.dryRun) {
    logEvent(null, "dry_run_sms", JSON.stringify({ to, from: fromNumber, body }));
    console.log(`[dry-run sms] from=${fromNumber || "default"} to=${to} body=${body}`);
    return;
  }
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = fromNumber || process.env.TWILIO_FROM_NUMBER || config.client.twilioNumber;
  if (!accountSid || !authToken || !from) throw new Error("Missing Twilio credentials or from number");
  const params = new URLSearchParams({ To: to, From: from, Body: body });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  if (!response.ok) throw new Error(`Twilio SMS failed: ${response.status} ${await response.text()}`);
}

function parseLeadMessage(body) {
  const postcode = body.match(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i)?.[0]?.toUpperCase() || null;
  return { issue: body, postcode };
}

function getLead(leadId) {
  return db.prepare("SELECT * FROM leads WHERE id = ?").get(leadId);
}

async function syncExternalLead(eventType, lead) {
  if (!lead) return;
  const client = getClientById(lead.client_id);
  const payload = {
    eventType,
    businessName: client.business_name,
    leadId: lead.id,
    customerPhone: lead.customer_phone,
    status: lead.status,
    issue: lead.issue,
    postcode: lead.postcode,
    firstCallAt: lead.first_call_at,
    customerReplyAt: lead.customer_reply_at,
    ownerNotifiedAt: lead.owner_notified_at,
    followupSentAt: lead.followup_sent_at,
    quoteSentAt: lead.quote_sent_at,
    quoteReminderSentAt: lead.quote_reminder_sent_at,
    updatedAt: lead.updated_at,
  };

  await Promise.allSettled([
    syncAirtable(payload),
    syncGoogleSheets(payload),
  ]);
}

async function syncAirtable(payload) {
  const airtable = config.integrations.airtable;
  const apiKey = process.env.AIRTABLE_API_KEY;
  if (!airtable.enabled || !apiKey || !airtable.baseId || !airtable.tableName) return;

  const url = `https://api.airtable.com/v0/${encodeURIComponent(airtable.baseId)}/${encodeURIComponent(airtable.tableName)}`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      records: [{
        fields: {
          Event: payload.eventType,
          Business: payload.businessName,
          "Lead ID": payload.leadId,
          Phone: payload.customerPhone,
          Status: payload.status,
          Issue: payload.issue || "",
          Postcode: payload.postcode || "",
          "Updated At": payload.updatedAt,
        },
      }],
    }),
  });

  if (!response.ok) logEvent(payload.leadId, "airtable_sync_failed", `${response.status} ${await response.text()}`);
}

async function syncGoogleSheets(payload) {
  const googleSheets = config.integrations.googleSheets;
  if (!googleSheets.enabled || !googleSheets.webhookUrl) return;

  const response = await fetch(googleSheets.webhookUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) logEvent(payload.leadId, "google_sheets_sync_failed", `${response.status} ${await response.text()}`);
}

function isValidTwilioRequest(req, params) {
  if (!config.automation.validateTwilioSignature) return true;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!authToken) return false;
  const signature = req.headers["x-twilio-signature"];
  const publicUrl = `${config.server.publicBaseUrl}${req.url}`;
  const data = publicUrl + Object.keys(params).sort().map((key) => key + params[key]).join("");
  const expected = crypto.createHmac("sha1", authToken).update(data).digest("base64");
  return crypto.timingSafeEqual(Buffer.from(signature || ""), Buffer.from(expected));
}

function logEvent(leadId, type, body) {
  db.prepare("INSERT INTO events (lead_id, type, body) VALUES (?, ?, ?)").run(leadId, type, body || "");
}

function template(value, vars) {
  return String(value).replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? "");
}

async function readForm(req) {
  const body = await readBody(req);
  return Object.fromEntries(new URLSearchParams(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => { data += chunk; });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function json(res, status, value) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value, null, 2));
}

function html(res, status, value) {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
  res.end(value);
}

function xml(res, status, value) {
  res.writeHead(status, { "content-type": "text/xml" });
  res.end(value);
}

function page(title, body) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #142019; background: #f6f7f4; }
    main { max-width: 1180px; margin: 0 auto; padding: 28px; }
    section { margin: 0 0 22px; padding: 20px; background: #fff; border: 1px solid #dce2dd; border-radius: 8px; }
    h1, h2 { margin: 0 0 12px; letter-spacing: 0; }
    h1 { font-size: 34px; }
    h2 { font-size: 21px; }
    a { color: #116846; font-weight: 750; }
    .button { display: inline-flex; align-items: center; min-height: 38px; border-radius: 8px; padding: 8px 12px; background: #116846; color: #fff; text-decoration: none; }
    code { display: block; padding: 12px; margin: 7px 0 16px; border-radius: 8px; background: #101814; color: #f5fff8; overflow-x: auto; }
    label { display: block; font-weight: 800; margin-top: 10px; }
    .hero { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
    .muted { color: #5f6a64; margin: 0; }
    .status { border-radius: 999px; padding: 9px 13px; font-weight: 850; white-space: nowrap; }
    .status.warn { background: #fff2d9; color: #8a4f00; }
    .status.live { background: #e4f4eb; color: #116846; }
    .form { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    input { min-height: 42px; border: 1px solid #cfd8d2; border-radius: 8px; padding: 9px 10px; font: inherit; }
    button { min-height: 38px; border: 0; border-radius: 8px; padding: 8px 12px; background: #116846; color: #fff; font-weight: 850; cursor: pointer; }
    button.danger { background: #b42318; }
    .inline-form { display: inline-block; margin: 12px 8px 0 0; }
    .checklist { display: grid; gap: 10px; }
    .check { display: flex; align-items: center; gap: 10px; padding: 11px; border: 1px solid #dce2dd; border-radius: 8px; background: #fbfcfa; }
    .check input { min-height: auto; width: 18px; height: 18px; }
    .table { display: grid; gap: 8px; }
    .row { display: grid; grid-template-columns: 1.4fr 1fr 1fr 0.8fr auto; gap: 10px; align-items: center; padding: 10px; border: 1px solid #e1e6e2; border-radius: 8px; background: #fbfcfa; }
    .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 16px 0; }
    .card { border: 1px solid #e1e6e2; border-radius: 8px; padding: 13px; background: #fbfcfa; }
    .card span { display: block; color: #5f6a64; font-size: 13px; margin-bottom: 7px; }
    .card strong { font-size: 18px; overflow-wrap: anywhere; }
    @media (max-width: 820px) {
      main { padding: 14px; }
      .form, .grid, .row { grid-template-columns: 1fr; }
      .hero { align-items: flex-start; flex-direction: column; }
    }
  </style>
</head>
<body><main>${body}</main></body>
</html>`;
}

function escapeXml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function escapeHtml(value) {
  return escapeXml(value);
}

function checkbox(name, label, checked) {
  return `<label class="check"><input type="checkbox" name="${name}" value="1" ${checked ? "checked" : ""}><span>${escapeHtml(label)}</span></label>`;
}
