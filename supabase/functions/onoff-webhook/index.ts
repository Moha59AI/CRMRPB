import { handlers } from '../_shared/onoff-handlers.mjs';

const app = handlers(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
Deno.serve(app.webhook);
