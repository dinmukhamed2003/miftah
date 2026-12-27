import { withSupabase } from '@supabase/server'
import { sender } from '../_shared/push.ts'
import { answer } from '../_shared/rules.ts'
import { remind } from './handler.ts'

export default {
  // Ключ проверяет сама функция: его знает только расписание базы
  fetch: withSupabase({ auth: 'none' }, (req, ctx) =>
    answer(() => remind(ctx.supabaseAdmin, sender(Deno.env.get('PUSH_PRIVATE_KEY')!), req.headers.get('x-remind-key'))),
  ),
}
