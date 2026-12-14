import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GOOGLE_CLIENT_EMAIL = Deno.env.get("GOOGLE_SEARCH_CONSOLE_CLIENT_EMAIL") || "";
const GOOGLE_PRIVATE_KEY = Deno.env.get("GOOGLE_SEARCH_CONSOLE_PRIVATE_KEY") || "";
const GOOGLE_SITE_URL = Deno.env.get("GOOGLE_SEARCH_CONSOLE_SITE_URL") || "https://wakilisha.africa/";
const REPORTING_SCHEDULER_TOKEN = Deno.env.get("REPORTING_SCHEDULER_TOKEN") || "";

const SCOPES = "https://www.googleapis.com/auth/webmasters.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_PAGE_SIZE = 25000;
const MAX_IMPORT_ROWS = 100000;
const MAX_IMPORT_DAYS = 28;
const DB_INSERT_SIZE = 1000;

const ALLOWED_ORIGINS = [
  "https://wakilisha.africa",
  "https://www.wakilisha.africa",
  "https://staging.wakilisha.africa",
  "http://localhost:5173",
  "http://localhost:4173",
  "http://localhost:3000",
];

function cors(req: Request) {
  const origin = req.headers.get("Origin") || "";
  const allowed = ALLOWED_ORIGINS.includes(origin) || origin.endsWith(".wakilisha.africa")
    ? origin
    : ALLOWED_ORIGINS[0];

  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(data: unknown, headers: Record<string, string>, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

function base64Url(input: ArrayBuffer | string) {
  const bytes = typeof input === "string"
    ? new TextEncoder().encode(input)
    : new Uint8Array(input);

  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function pemToArrayBuffer(pem: string) {
  const normalized = pem.replace(/\\n/g, "\n");
  const body = normalized
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s/g, "");

  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function createJwtAssertion() {
  if (!GOOGLE_CLIENT_EMAIL || !GOOGLE_PRIVATE_KEY) {
    throw new Error("Google Search Console service account secrets are not configured.");
  }

  const now = Math.floor(Date.now() / 1000);

  const header = {
    alg: "RS256",
    typ: "JWT",
  };

  const payload = {
    iss: GOOGLE_CLIENT_EMAIL,
    scope: SCOPES,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  };

  const unsigned = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify(payload))}`;

  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(GOOGLE_PRIVATE_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  );

  return `${unsigned}.${base64Url(signature)}`;
}

async function getGoogleAccessToken() {
  const assertion = await createJwtAssertion();

  const params = new URLSearchParams();
  params.set("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer");
  params.set("assertion", assertion);

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
    signal: AbortSignal.timeout(15000),
  });

  const payload = await response.json();

  if (!response.ok) {
    throw new Error(`Google Search Console token request failed (HTTP ${response.status}).`);
  }

  if (!payload.access_token) throw new Error("Google token response did not include an access token.");

  return String(payload.access_token);
}

function toDateString(date: Date) {
  return date.toISOString().slice(0, 10);
}

// Search Analytics reporting dates are Pacific dates, not Nairobi or UTC days.
function defaultDateRange(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  const end = new Date(`${value("year")}-${value("month")}-${value("day")}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 3);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (MAX_IMPORT_DAYS - 1));
  return { startDate: toDateString(start), endDate: toDateString(end) };
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && toDateString(date) === value;
}

function validatedImport(body: Record<string, unknown>, configuredSite: string, now = new Date()) {
  const defaults = defaultDateRange(now);
  const custom = Object.hasOwn(body, "startDate") || Object.hasOwn(body, "endDate");
  const startDate = custom ? body.startDate : defaults.startDate;
  const endDate = custom ? body.endDate : defaults.endDate;
  if (!validDate(startDate) || !validDate(endDate) || startDate > endDate ||
      endDate > defaults.endDate ||
      (Date.parse(endDate) - Date.parse(startDate)) / 86400000 + 1 > MAX_IMPORT_DAYS) {
    throw new Error("Select a valid finalized Search Console window of at most 28 days.");
  }
  const siteUrl = configuredSite.trim();
  if (!siteUrl) throw new Error("GOOGLE_SEARCH_CONSOLE_SITE_URL is not configured.");
  if (Object.hasOwn(body, "siteUrl") && body.siteUrl !== siteUrl) {
    throw new Error("Search Console imports must use the configured property.");
  }
  return { siteUrl, startDate, endDate };
}

async function getUser(req: Request) {
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return null;

  const token = auth.replace("Bearer ", "");
  const client = createClient(SUPABASE_URL, SERVICE_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) return null;
  return user;
}

async function isAdministrator(db: ReturnType<typeof createClient>, userId: string) {
  const { data, error } = await db
    .from("user_role_assignments")
    .select("role_key")
    .eq("user_id", userId)
    .eq("status", "active")
    .eq("role_key", "administrator")
    .or("expires_at.is.null,expires_at.gt.now()")
    .limit(1);

  if (error) return false;
  return Boolean(data?.length);
}

async function fetchSearchAnalytics(args: {
  accessToken: string;
  siteUrl: string;
  startDate: string;
  endDate: string;
  dimensions: string[];
  startRow?: number;
  rowLimit?: number;
}) {
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(args.siteUrl)}/searchAnalytics/query`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${args.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      startDate: args.startDate,
      endDate: args.endDate,
      dimensions: args.dimensions,
      type: "web",
      rowLimit: args.rowLimit ?? GOOGLE_PAGE_SIZE,
      startRow: args.startRow || 0,
      dataState: "final",
    }),
    signal: AbortSignal.timeout(30000),
  });

  const payload = await response.json();

  if (!response.ok) {
    throw new Error(`Google Search Analytics request failed (HTTP ${response.status}).`);
  }

  return payload;
}

// Keep only one provider page in memory. The completed run is the visibility
// boundary: partially stored pages remain attached to a non-succeeded run.
async function importQueryPages(
  loadPage: (startRow: number, rowLimit: number) => Promise<unknown>,
  storeRows: (rows: any[]) => Promise<void>,
) {
  let rowCount = 0, totalClicks = 0, totalImpressions = 0, weightedPositionTotal = 0;
  for (;;) {
    const remaining = MAX_IMPORT_ROWS - rowCount;
    const rowLimit = Math.min(GOOGLE_PAGE_SIZE, remaining || 1);
    const payload = await loadPage(rowCount, rowLimit);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("Invalid Search Analytics response.");
    }
    const result = payload as Record<string, unknown>;
    const rows = Object.hasOwn(result, "rows") ? result.rows : [];
    if (!Array.isArray(rows) || rows.length > rowLimit) {
      throw new Error("Invalid Search Analytics page.");
    }
    if (remaining === 0 && rows.length) {
      throw new Error("Search Analytics import exceeded the row budget. Use a shorter date window.");
    }
    for (const row of rows) {
      if (!row || !Array.isArray(row.keys) || row.keys.length !== 2 ||
          row.keys.some((key: unknown) => typeof key !== "string" || !key.trim()) ||
          ![row.clicks, row.impressions, row.ctr, row.position].every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0) ||
          !Number.isSafeInteger(row.clicks) || !Number.isSafeInteger(row.impressions) ||
          row.ctr > 1 || row.clicks > row.impressions) {
        throw new Error("Invalid Search Analytics query-page row.");
      }
      totalClicks += row.clicks;
      totalImpressions += row.impressions;
      weightedPositionTotal += row.position * row.impressions;
    }
    for (let offset = 0; offset < rows.length; offset += DB_INSERT_SIZE) {
      await storeRows(rows.slice(offset, offset + DB_INSERT_SIZE));
    }
    rowCount += rows.length;
    if (rows.length < rowLimit) break;
  }
  return {
    rowCount, totalClicks, totalImpressions,
    averageCtr: totalImpressions ? totalClicks / totalImpressions : 0,
    averagePosition: totalImpressions ? weightedPositionTotal / totalImpressions : 0,
  };
}

const ATTEMPT_FIELDS = "id,status,site_url,start_date,end_date,started_at,completed_at";

async function latestPayload(db: ReturnType<typeof createClient>, siteUrl: string) {
  const [successful, attempt] = await Promise.all([
    db.from("seo_search_console_sync_runs").select("*")
      .eq("site_url", siteUrl).eq("status", "succeeded")
      .eq("dimensions", "{query,page}")
      .order("end_date", { ascending: false })
      .order("completed_at", { ascending: false, nullsFirst: false })
      .order("started_at", { ascending: false })
      .order("id", { ascending: false }).limit(1).maybeSingle(),
    db.from("seo_search_console_sync_runs").select(ATTEMPT_FIELDS)
      .eq("site_url", siteUrl).eq("dimensions", "{query,page}").order("started_at", { ascending: false })
      .order("id", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const { data: run, error: runError } = successful;
  if (runError) throw new Error("Search Console run history could not load.");
  if (attempt.error) throw new Error("Search Console latest attempt could not load.");
  if (!run) return { run: null, rows: [], latestAttempt: attempt.data };

  const { data: rows, error: rowsError } = await db
    .from("seo_search_console_rows")
    .select("*")
    .eq("run_id", run.id)
    .order("impressions", { ascending: false })
    .order("id", { ascending: false })
    .limit(500);

  if (rowsError) throw new Error("Search Console report rows could not load.");
  return {
    run,
    rows: rows || [],
    latestAttempt: attempt.data,
  };
}

Deno.serve(async (req) => {
  const headers = cors(req);

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  const db = createClient(SUPABASE_URL, SERVICE_KEY);
  // Dedicated scheduler credential; never copy the database service-role key
  // into a cron request. Browser fields cannot grant scheduler authority.
  const schedulerToken = req.headers.get("x-wk-reporting-scheduler");
  let scheduled = false;
  if (schedulerToken !== null) {
    if (req.method !== "POST" || REPORTING_SCHEDULER_TOKEN.length < 32 || schedulerToken.length > 512) {
      return json({ ok: false, error: "Scheduler authorization required." }, headers, 403);
    }
    const enc = new TextEncoder();
    const expected = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(REPORTING_SCHEDULER_TOKEN)));
    const supplied = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(schedulerToken)));
    let difference = 0;
    for (let i = 0; i < expected.length; i++) difference |= expected[i] ^ supplied[i];
    if (difference !== 0) return json({ ok: false, error: "Scheduler authorization required." }, headers, 403);
    scheduled = true;
  }
  const user = scheduled ? null : await getUser(req);
  if (!scheduled && !user) return json({ ok: false, error: "Unauthorized." }, headers, 401);
  if (!scheduled && !(await isAdministrator(db, user!.id))) {
    return json({ ok: false, error: "Forbidden. Administrator access required." }, headers, 403);
  }

  if (req.method === "GET") {
    try {
      return json({ ok: true, data: await latestPayload(db, GOOGLE_SITE_URL.trim()) }, headers);
    } catch (error) {
      return json({ ok: false, error: error instanceof Error ? error.message : "Search Console report could not load." }, headers, 500);
    }
  }

  if (req.method !== "POST") {
    return json({ ok: false, error: "Method not allowed." }, headers, 405);
  }

  let range: ReturnType<typeof validatedImport>;
  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid import request.");
    range = validatedImport(scheduled ? {} : body, GOOGLE_SITE_URL);
  } catch (error) {
    return json({ ok: false, error: error instanceof Error ? error.message : "Invalid import request." }, headers, 400);
  }
  const siteUrl = range.siteUrl;

  const { data: claim, error: runError } = await db.rpc("admin_gsc_claim_import_v1", {
    p_site_url: siteUrl, p_start_date: range.startDate, p_end_date: range.endDate,
    p_actor: user?.id ?? null, p_scheduled: scheduled,
  });
  if (runError || !claim) {
    return json({ ok: false, error: "Could not create Search Console sync run." }, headers, 500);
  }
  if (claim.state === "already_complete") {
    try { return json({ ok: true, data: await latestPayload(db, siteUrl), reused: true }, headers); }
    catch { return json({ ok: false, error: "Search Console report could not load." }, headers, 500); }
  }
  if (claim.state === "busy" || claim.state === "cooldown") {
    return json({ ok: false, error: "Search Console synchronization is already active or recently attempted." }, headers, 409);
  }
  if (claim.state !== "claimed" || typeof claim.runId !== "string") {
    return json({ ok: false, error: "Search Console claim could not be confirmed." }, headers, 500);
  }
  const run = { id: claim.runId };

  try {
    const accessToken = await getGoogleAccessToken();

    const summary = await importQueryPages(
      (startRow, rowLimit) => fetchSearchAnalytics({
        accessToken, siteUrl, startDate: range.startDate, endDate: range.endDate,
        dimensions: ["query", "page"], startRow, rowLimit,
      }),
      async (batch) => {
        const rowsToInsert = batch.map((row) => ({
          run_id: run.id, site_url: siteUrl, start_date: range.startDate, end_date: range.endDate,
          dimension_set: "query_page", query: row.keys[0], page_url: row.keys[1],
          clicks: row.clicks, impressions: row.impressions, ctr: row.ctr, position: row.position,
          raw_row: row,
        }));
        const { error } = await db.from("seo_search_console_rows").insert(rowsToInsert);
        if (error) throw new Error("Search Console report rows could not be stored.");
      },
    );

    // Read the same bounded preview returned by GET before committing success.
    const { data: reportRows, error: reportError } = await db
      .from("seo_search_console_rows")
      .select("*")
      .eq("run_id", run.id)
      .order("impressions", { ascending: false })
      .order("id", { ascending: false })
      .limit(500);
    if (reportError) throw new Error("Search Console report rows could not be confirmed.");

    const { data: completedRun, error: completionError } = await db.rpc("admin_gsc_complete_import_v1", {
      p_run_id: run.id, p_expected_rows: summary.rowCount,
    });

    if (completionError || !completedRun) throw new Error("Search Console run completion could not be confirmed.");

    return json({
      ok: true,
      data: {
        run: completedRun,
        rows: reportRows ?? [],
        latestAttempt: {
          id: completedRun.id, status: completedRun.status, site_url: completedRun.site_url,
          start_date: completedRun.start_date, end_date: completedRun.end_date,
          started_at: completedRun.started_at, completed_at: completedRun.completed_at,
        },
      },
    }, headers);
  } catch (error) {
    // Only authored safe operational errors may leave the worker.
    const detail = error instanceof Error ? error.message : "";
    const message = /^(Google Search Console (?:service account secrets are not configured\.|token request failed \(HTTP \d{3}\)\.)|Google Search Analytics request failed \(HTTP \d{3}\)\.|Invalid Search Analytics (?:response|page|query-page row)\.|Search Analytics import exceeded the row budget\. Use a shorter date window\.|Search Console report rows could not be (?:stored|confirmed)\.|Search Console run completion could not be confirmed\.)$/.test(detail)
      ? detail : "Search Console synchronization failed.";

    const { error: failureRecordError } = await db
      .from("seo_search_console_sync_runs")
      .update({
        status: "failed",
        completed_at: new Date().toISOString(),
        error_message: message,
      })
      .eq("id", run.id)
      .eq("status", "running");

    if (failureRecordError) console.error("[search-console-sync] failed run status could not be recorded");
    return json({ ok: false, error: message }, headers, 500);
  }
});
