import { createClient } from "@/lib/supabase/server";

/**
 * Signs out on the server so `NavUser`, which is on every page, does not ship supabase-js for one
 * click. Loading that library on click instead would break on a bad connection: Turbopack remembers
 * a failed chunk load, so the button would stay dead until the app was restarted. And unlike a
 * Server Action, this URL is the same in every build, so a page left open across a deploy still
 * signs out.
 */
export async function POST() {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error("signout: supabase.auth.signOut failed", { error: error.message });
    return Response.json({ error: error.message }, { status: 502 });
  }
  return new Response(null, { status: 204 });
}
