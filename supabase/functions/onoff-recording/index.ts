import { playbackHandler } from '../_shared/onoff-recordings.mjs';

Deno.serve(playbackHandler(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')));
