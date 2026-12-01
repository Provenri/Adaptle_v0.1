import { errorResponse } from '../_shared/http.ts';
import { resolveVerifiedAdaptation } from '../booksearch-proxy/adaptation-resolver.ts';
import { handleRefresh } from './handler.ts';

Deno.serve((request) => {
  const url = Deno.env.get('SUPABASE_URL')?.replace(/\/$/, '');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return errorResponse('Service is not configured', 503);
  return handleRefresh(request, { url, key }, resolveVerifiedAdaptation);
});
