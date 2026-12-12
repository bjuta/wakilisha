import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createSeoPublicationProjection } from "../_shared/seo-publication-projection.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SITE_BASE_URL = (Deno.env.get("SITE_BASE_URL") || "https://wakilisha.africa").replace(/\/+$/, "");
const PRO_API_URL = Deno.env.get("PRO_SITEMAPS_API_URL") || "";
const PRO_API_KEY = Deno.env.get("PRO_SITEMAPS_API_KEY") || "";
const PRO_SITE_ID = Deno.env.get("PRO_SITEMAPS_SITE_ID") || "";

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

function xml(data: string, headers: Record<string, string>, status = 200) {
  return new Response(data, {
    status,
    headers: {
      ...headers,
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=900",
    },
  });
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

async function hasCapability(db: ReturnType<typeof createClient>, userId: string, capability: string) {
  const { data: roles } = await db
    .from("user_role_assignments")
    .select("role_key,role_definitions!inner(role_capabilities(capability_key))")
    .eq("user_id", userId)
    .eq("status", "active")
    .or("expires_at.is.null,expires_at.gt.now()");

  if (!roles?.length) return false;
  if (roles.some((role: any) => role.role_key === "administrator")) return true;

  const caps = new Set<string>();
  for (const role of roles as any[]) {
    for (const cap of role.role_definitions?.role_capabilities ?? []) {
      caps.add(String(cap.capability_key));
    }
  }
  return caps.has(capability);
}

const { buildInternalItems, buildXml, sha256, buildSeoMetadataManifest } = createSeoPublicationProjection(SITE_BASE_URL);

async function triggerProSitemaps(method: string) {
  if (!PRO_API_URL || !PRO_API_KEY || !PRO_SITE_ID) {
    return { configured: false, message: "Pro-Sitemaps secrets are not fully configured." };
  }

  const body = new URLSearchParams();
  body.set("method", method);
  body.set("api_key", PRO_API_KEY);
  body.set("site_id", PRO_SITE_ID);

  const response = await fetch(PRO_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  const text = await response.text();

  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // keep raw text
  }

  return {
    configured: true,
    ok: response.ok,
    status: response.status,
    method,
    result: parsed,
  };
}

async function latestSnapshot(db: ReturnType<typeof createClient>) {
  const { data, error } = await db
    .from("seo_sitemap_snapshots")
    .select("*")
    .in("status", ["published", "generated"])
    .order("generated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data;
}

Deno.serve(async (req) => {
  const headers = cors(req);

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  const db = createClient(SUPABASE_URL, SERVICE_KEY);
  const url = new URL(req.url);
  const action = url.searchParams.get("action") || "";

  if (
    req.method === "GET" &&
    action === "xml_live"
  ) {
    const { items } = await buildInternalItems(db);
    return xml(buildXml(items), headers);
  }

  if (req.method === "GET" && action === "metadata") {
    const metadata = await buildSeoMetadataManifest(db);
    return json({
      ok: true,
      data: {
        generatedAt: new Date().toISOString(),
        count: Object.keys(metadata).length,
        metadata,
      },
    }, headers);
  }

  if (req.method === "GET" && action === "xml") {
    const snapshot = await latestSnapshot(db);
    if (!snapshot?.xml_content) {
      const { items } = await buildInternalItems(db);
      return xml(buildXml(items), headers);
    }
    return xml(String(snapshot.xml_content), headers);
  }

  const user = await getUser(req);
  if (!user) return json({ ok: false, error: "Unauthorized" }, headers, 401);

  const allowed = await hasCapability(db, user.id, "manage_settings");
  if (!allowed) return json({ ok: false, error: "Insufficient privilege" }, headers, 403);

  if (req.method === "GET") {
    const snapshot = await latestSnapshot(db);
    return json({ ok: true, data: { snapshot } }, headers);
  }

  const body = await req.json().catch(() => ({}));
  const requestedAction = String(body.action || "generate");

  if (requestedAction === "pro_update") {
    const result = await triggerProSitemaps("update_sitemap");
    return json({ ok: true, data: result }, headers);
  }

  const { items } = await buildInternalItems(db);
  const xmlContent = buildXml(items);
  const hash = await sha256(xmlContent);
  const proResult = requestedAction === "generate_and_pro_update"
    ? await triggerProSitemaps("update_sitemap")
    : {};

  const { data: snapshot, error } = await db
    .from("seo_sitemap_snapshots")
    .insert({
      status: "generated",
      source: requestedAction === "generate_and_pro_update" ? "mixed" : "internal",
      base_url: SITE_BASE_URL,
      url_count: items.length,
      xml_content: xmlContent,
      xml_sha256: hash,
      pro_sitemaps_site_id: PRO_SITE_ID || null,
      pro_sitemaps_result_json: proResult,
      generated_by: user.id,
    })
    .select("*")
    .single();

  if (error) return json({ ok: false, error: error.message }, headers, 500);

  const rows = items.map((item) => ({
    snapshot_id: snapshot.id,
    loc: item.loc,
    lastmod: item.lastmod ?? null,
    url_type: item.url_type,
    source_table: item.source_table ?? null,
    source_id: item.source_id ?? null,
    included: true,
  }));

  if (rows.length > 0) {
    await db.from("seo_sitemap_url_items").insert(rows);
  }

  return json({
    ok: true,
    data: {
      snapshot,
      urlCount: items.length,
      proResult,
    },
  }, headers);
});
