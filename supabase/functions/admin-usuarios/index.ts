// Portar Fixo — administração de usuários (só admin ativo). NetOps 2026-12-15
import { emailDoUsuario, usuarioChamador } from "./_auth.ts";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const URL_ = Deno.env.get("SUPABASE_URL")!, SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const H = { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" };
  try {
    const quem = await usuarioChamador(req, URL_, SR);
    if (!quem || quem.perfil !== "admin") return json({ error: "Acesso permitido só para administradores." }, 403);
    const b = await req.json();
    const acao = String(b?.acao || "");
    const nome = String(b?.nome || "").trim();
    const usuario = String(b?.usuario || "").trim();
    const senha = String(b?.senha || "");
    const perfil = b?.perfil === "admin" ? "admin" : "atendente";
    const validarUsuario = () => /^[A-Za-z0-9._-]{2,40}$/.test(usuario);
    const validarSenha = () => senha.length >= 8;

    if (acao === "criar") {
      if (!nome || !validarUsuario()) return json({ error: "Informe nome e um usuário válido (letras, números, ponto, hífen)." }, 400);
      if (!validarSenha()) return json({ error: "A senha precisa ter pelo menos 8 caracteres." }, 400);
      const dup = await fetch(`${URL_}/rest/v1/usuarios?usuario=ilike.${encodeURIComponent(usuario)}&select=id`, { headers: H });
      if ((await dup.json())?.length) return json({ error: "Já existe um usuário com esse nome de login." }, 409);
      const cu = await fetch(`${URL_}/auth/v1/admin/users`, { method: "POST", headers: H,
        body: JSON.stringify({ email: emailDoUsuario(usuario), password: senha, email_confirm: true, user_metadata: { trocar_senha: true } }) });
      const nu = await cu.json();
      if (!cu.ok) return json({ error: "Não foi possível criar o login.", detalhe: nu?.msg || nu?.message }, 400);
      const ins = await fetch(`${URL_}/rest/v1/usuarios`, { method: "POST", headers: { ...H, Prefer: "return=minimal" },
        body: JSON.stringify({ nome, usuario, perfil, ativo: true, auth_user_id: nu.id, senha: "" }) });
      if (!ins.ok) {
        await fetch(`${URL_}/auth/v1/admin/users/${nu.id}`, { method: "DELETE", headers: H });
        return json({ error: "Não foi possível gravar o usuário." }, 400);
      }
      return json({ ok: true });
    }

    const id = String(b?.id || "");
    if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "Usuário inválido." }, 400);
    const r = await fetch(`${URL_}/rest/v1/usuarios?id=eq.${id}&select=id,auth_user_id,usuario`, { headers: H });
    const alvo = (await r.json())?.[0];
    if (!alvo) return json({ error: "Usuário não encontrado." }, 404);

    if (acao === "atualizar") {
      if (!nome || !validarUsuario()) return json({ error: "Informe nome e um usuário válido." }, 400);
      if (senha && !validarSenha()) return json({ error: "A senha precisa ter pelo menos 8 caracteres." }, 400);
      if (alvo.auth_user_id === quem.auth_user_id && perfil !== "admin") return json({ error: "Você não pode tirar o seu próprio acesso de administrador." }, 400);
      if (usuario.toLowerCase() !== String(alvo.usuario).toLowerCase()) {
        const dup = await fetch(`${URL_}/rest/v1/usuarios?usuario=ilike.${encodeURIComponent(usuario)}&id=neq.${id}&select=id`, { headers: H });
        if ((await dup.json())?.length) return json({ error: "Já existe um usuário com esse nome de login." }, 409);
      }
      const attrs: Record<string, unknown> = { email: emailDoUsuario(usuario), email_confirm: true };
      if (senha) { attrs.password = senha; attrs.user_metadata = { trocar_senha: true }; }
      const up = await fetch(`${URL_}/auth/v1/admin/users/${alvo.auth_user_id}`, { method: "PUT", headers: H, body: JSON.stringify(attrs) });
      if (!up.ok) return json({ error: "Não foi possível atualizar o login." }, 400);
      const pt = await fetch(`${URL_}/rest/v1/usuarios?id=eq.${id}`, { method: "PATCH", headers: { ...H, Prefer: "return=minimal" },
        body: JSON.stringify({ nome, usuario, perfil }) });
      if (!pt.ok) return json({ error: "Não foi possível salvar o usuário." }, 400);
      return json({ ok: true });
    }

    if (acao === "status") {
      const ativo = b?.ativo === true;
      if (!ativo && alvo.auth_user_id === quem.auth_user_id) return json({ error: "Você não pode desativar a si mesmo." }, 400);
      const up = await fetch(`${URL_}/auth/v1/admin/users/${alvo.auth_user_id}`, { method: "PUT", headers: H,
        body: JSON.stringify({ ban_duration: ativo ? "none" : "876000h" }) });
      if (!up.ok) return json({ error: "Não foi possível alterar o login." }, 400);
      const pt = await fetch(`${URL_}/rest/v1/usuarios?id=eq.${id}`, { method: "PATCH", headers: { ...H, Prefer: "return=minimal" }, body: JSON.stringify({ ativo }) });
      if (!pt.ok) return json({ error: "Não foi possível alterar o usuário." }, 400);
      return json({ ok: true });
    }
    return json({ error: "Ação desconhecida." }, 400);
  } catch (_e) {
    return json({ error: "Erro inesperado." }, 500);
  }
});
