import { createClient } from "@supabase/supabase-js";
import { supabasePublicEnvOrNull } from "../supabase/env";

// A free Supabase project is paused after a week without database activity.
// Vercel calls this once a day (see vercel.json) and it runs one tiny read,
// which counts as activity. It reads as the anonymous role, so row-level
// security returns no rows and nothing about any user leaves the database.
//
// Vercel sends `Authorization: Bearer <CRON_SECRET>` on cron calls when the
// CRON_SECRET variable is set. Without the secret the endpoint refuses every
// call, so nobody else can use it to make the app hit the database.

export async function keepAliveResponse(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ ok: false, error: "CRON_SECRET is not set." }, { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }

  const env = supabasePublicEnvOrNull();
  if (!env) {
    return Response.json({ ok: false, error: "Supabase is not configured." }, { status: 503 });
  }

  const supabase = createClient(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await supabase.from("documents").select("id").limit(1);
  if (error) {
    return Response.json({ ok: false, error: "Supabase query failed." }, { status: 502 });
  }
  return Response.json({ ok: true });
}
