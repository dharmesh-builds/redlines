import { keepAliveResponse } from "../../../lib/api/keep-alive-api";

// Never cache: each cron call has to reach the database.
export const dynamic = "force-dynamic";

// GET /api/keep-alive: called daily by Vercel Cron to keep Supabase from pausing.
export async function GET(request: Request) {
  return keepAliveResponse(request);
}
