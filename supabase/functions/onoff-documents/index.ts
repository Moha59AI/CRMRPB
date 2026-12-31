import { documentSmsHandler } from '../_shared/onoff-documents.mjs';

Deno.serve(documentSmsHandler(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')));
