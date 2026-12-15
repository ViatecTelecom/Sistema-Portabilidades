// Verificação do chamador (comum às funções do Portar Fixo) — NetOps 2026-12-15
export const DOMINIO_LOGIN = "usuarios.portarfixo.viatectelecom.com.br";
export function emailDoUsuario(usuario: string) {
  return `${String(usuario || "").trim().toLowerCase()}@${DOMINIO_LOGIN}`;
}
export async function usuarioChamador(req: Request, url: string, service: string) {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token || token.startsWith("sb_")) return null;
  const u = await fetch(`${url}/auth/v1/user`, { headers: { apikey: service, Authorization: `Bearer ${token}` } });
  if (!u.ok) return null;
  const user = await u.json();
  if (!user?.id) return null;
  const r = await fetch(`${url}/rest/v1/usuarios?auth_user_id=eq.${user.id}&ativo=eq.true&select=id,nome,usuario,perfil,ativo`,
    { headers: { apikey: service, Authorization: `Bearer ${service}` } });
  if (!r.ok) return null;
  const rows = await r.json();
  return rows?.[0] ? { ...rows[0], auth_user_id: user.id } : null;
}
