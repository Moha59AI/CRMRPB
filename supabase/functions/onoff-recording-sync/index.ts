import { syncHandler } from '../_shared/onoff-recordings.mjs';

Deno.serve(syncHandler(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')));
