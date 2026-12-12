import { createClient } from "@supabase/supabase-js";
import { supabasePublicEnvOrNull } from "../supabase/env";

// A free Supabase project is paused after a week without enough database
// activity. Vercel calls this once a day (see vercel.json). It calls the
// public.keep_alive() function, which writes one heartbeat row
// (supabase/migrations/20261212000100_keep_alive.sql). A write is unambiguous
// activity, and the stored time proves the cron ran.
//
// If that migration hasn't been applied yet, it falls back to a read of
// `documents` as the anonymous role (RLS returns no rows), so a deploy that
// lands before the migration still pings the database.
//
// Vercel sends `Authorization: Bearer <CRON_SECRET>` on cron calls when the
// CRON_SECRET variable is set. Without the secret the endpoint refuses every
// call. Each call logs one line, so Vercel's runtime logs show every run.

// PostgREST's code for "function not found in the schema cache".
const FUNCTION_MISSING = "PGRST202";

export async function keepAliveResponse(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return reply(503, { ok: false, error: "CRON_SECRET is not set." });

  const sent = request.headers.get("authorization")?.trim();
  if (sent !== `Bearer ${secret}`) return reply(401, { ok: false, error: "Unauthorized." });

  const env = supabasePublicEnvOrNull();
  if (!env) return reply(503, { ok: false, error: "Supabase is not configured." });

  const supabase = createClient(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const ping = await supabase.rpc("keep_alive");
  if (!ping.error) return reply(200, { ok: true, mode: "write", pingedAt: ping.data });
  if (ping.error.code !== FUNCTION_MISSING) {
    return reply(502, { ok: false, error: "Supabase heartbeat failed.", code: ping.error.code });
  }

  const read = await supabase.from("documents").select("id").limit(1);
  if (read.error) {
    return reply(502, { ok: false, error: "Supabase query failed.", code: read.error.code });
  }
  return reply(200, { ok: true, mode: "read" });
}

function reply(status: number, body: Record<string, unknown>): Response {
  // One line per call, for Vercel's runtime logs. Never includes the secret.
  console.log(JSON.stringify({ route: "keep-alive", status, ...body }));
  return Response.json(body, { status });
}
