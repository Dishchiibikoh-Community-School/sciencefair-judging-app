import { createClient } from "@supabase/supabase-js";

const supabaseUrl  = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey  = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error(
    "[supabase] Missing env vars — copy .env.example to .env and fill in your project credentials."
  );
}

export const supabase = createClient(supabaseUrl, supabaseKey);

// "Is this the signed-in admin's account password?" — for "Forgot your PIN?" (2026-12-11).
// Asks Supabase Auth directly. NOT supabase.auth.signInWithPassword(): that REPLACES the session
// this tab is signed in with. NOT a second supabase-js client either: it warns in the console, and
// its signOut() revokes EVERY session of the account unless told otherwise. The throw-away session
// a correct password creates is revoked straight away with scope=local (that session only).
// → "ok" | "wrong" | "limited" (too many tries — Supabase's own rate limit) | "error" (network etc.)
export async function checkAccountPassword(email, password) {
  try {
    const r = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (r.ok) {
      const body = await r.json().catch(() => ({}));
      if (body?.access_token) {
        fetch(`${supabaseUrl}/auth/v1/logout?scope=local`, {
          method: "POST", headers: { apikey: supabaseKey, Authorization: `Bearer ${body.access_token}` },
        }).catch(() => {});
      }
      return "ok";
    }
    if (r.status === 429) return "limited";
    if (r.status === 400 || r.status === 401 || r.status === 422) return "wrong";
    return "error";
  } catch {
    return "error";
  }
}
