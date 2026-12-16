import 'server-only';
import { createClient } from '@supabase/supabase-js';

/**
 * Cliente com a chave service_role: cria e apaga usuários e troca senhas. Só no servidor e só nas rotas de admin.
 * A chave NUNCA pode ter o prefixo NEXT_PUBLIC_ (iria para o navegador).
 */
export function supabaseAdmin() {
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chave) throw new Error('SUPABASE_SERVICE_ROLE_KEY não está definida no .env.local do lobot-chat.');
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, chave, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
