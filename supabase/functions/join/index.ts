import { withSupabase } from '@supabase/server'
import { answer } from '../_shared/rules.ts'
import { join } from './handler.ts'

export default {
  fetch: withSupabase({ auth: 'publishable' }, (req, ctx) =>
    answer(async () => {
      const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'неизвестно'
      return join(ctx.supabaseAdmin, ip, await req.json().catch(() => ({})))
    }),
  ),
}
