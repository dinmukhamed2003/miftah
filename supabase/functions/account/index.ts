import { withSupabase } from '@supabase/server'
import { answer } from '../_shared/rules.ts'
import { account } from './handler.ts'

export default {
  fetch: withSupabase({ auth: 'user' }, (req, ctx) =>
    answer(async () => {
      const knows = async (email: string, password: string) => {
        const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: { apikey: req.headers.get('apikey') ?? '', 'content-type': 'application/json' },
          body: JSON.stringify({ email, password }),
        })
        await r.body?.cancel()
        return r.ok
      }
      return account({ admin: ctx.supabaseAdmin, uid: ctx.userClaims!.id, knows }, await req.json().catch(() => ({})))
    }),
  ),
}
