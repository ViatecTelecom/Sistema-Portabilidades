// Portar Fixo — webhook da Autentique. Só marca "assinado" depois de CONFIRMAR na API da Autentique. NetOps 2026-12-15
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

function documentoId(p: any): string | null {
  const c = [p?.document?.id, p?.document?.uuid, p?.data?.id, p?.data?.uuid, p?.data?.document_id, p?.data?.documentId,
    p?.data?.document?.id, p?.data?.document?.uuid, p?.signature?.document?.id, p?.signature?.document?.uuid,
    p?.data?.signature?.document?.id, p?.data?.signature?.document?.uuid, p?.object?.document?.id, p?.object?.document?.uuid,
    p?.event?.document?.id, p?.event?.document?.uuid, p?.event?.data?.id, p?.event?.data?.uuid,
    p?.event?.data?.document?.id, p?.event?.data?.document?.uuid];
  const v = c.find((x) => x !== undefined && x !== null && String(x).trim() !== "");
  return v ? String(v).trim() : null;
}

// Consulta a Autentique: assinado = todas as assinaturas do tipo SIGN assinadas e nenhuma recusada
async function confirmarNaAutentique(id: string, token: string) {
  const query = `query($id: UUID!) { document(id: $id) { id signatures { action { name } signed { created_at } rejected { created_at } } } }`;
  const r = await fetch("https://api.autentique.com.br/v2/graphql", { method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: { id } }) });
  const j = await r.json().catch(() => null);
  const doc = j?.data?.document;
  if (!r.ok || j?.errors || !doc) return { existe: false, assinado: false, recusado: false, erro: j?.errors?.[0]?.message || `HTTP ${r.status}` };
  const sign = (doc.signatures || []).filter((s: any) => String(s?.action?.name || "").toUpperCase() === "SIGN");
  const recusado = (doc.signatures || []).some((s: any) => s?.rejected);
  const assinado = sign.length > 0 && sign.every((s: any) => s?.signed) && !recusado;
  return { existe: true, assinado, recusado, erro: null };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const URL_ = Deno.env.get("SUPABASE_URL"), SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), AT = Deno.env.get("AUTENTIQUE_TOKEN");
  if (!URL_ || !SR || !AT) return json({ ok: false, error: "Configuração incompleta." }, 500);
  const H = { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" };
  try {
    const texto = await req.text();
    let payload: any = {};
    try { payload = JSON.parse(texto); } catch { payload = Object.fromEntries(new URLSearchParams(texto).entries()); }
    const id = documentoId(payload);
    if (!id || !/^[0-9a-zA-Z-]{8,80}$/.test(id)) return json({ ok: false, error: "Documento não identificado." }, 200);

    // só documentos que este sistema criou
    const r = await fetch(`${URL_}/rest/v1/portabilidades?autentique_document_id=eq.${encodeURIComponent(id)}&select=id,autentique_status`, { headers: H });
    const linhas = r.ok ? await r.json() : [];
    if (!linhas.length) return json({ ok: false, error: "Documento desconhecido." }, 200);

    const conf = await confirmarNaAutentique(id, AT);
    console.log("webhook autentique", JSON.stringify({ documento: id, ...conf }));
    if (!conf.existe) return json({ ok: false, error: "Não confirmado na Autentique." }, 200);

    if (conf.assinado) {
      const pendentes = linhas.filter((l: any) => l.autentique_status !== "assinado");
      if (pendentes.length) {
        const agora = new Date().toISOString();
        await fetch(`${URL_}/rest/v1/portabilidades?autentique_document_id=eq.${encodeURIComponent(id)}&autentique_status=neq.assinado`, {
          method: "PATCH", headers: { ...H, Prefer: "return=minimal" },
          body: JSON.stringify({ autentique_status: "assinado", status: "Assinado - pronto para enviar ao NOC",
            autentique_assinado_em: agora, termo_aceito: true, assinado_em: agora }) });
      }
      return json({ ok: true, confirmado: true, assinado: true, atualizou: pendentes.length });
    }
    if (conf.recusado) {
      await fetch(`${URL_}/rest/v1/portabilidades?autentique_document_id=eq.${encodeURIComponent(id)}&autentique_status=neq.assinado`, {
        method: "PATCH", headers: { ...H, Prefer: "return=minimal" }, body: JSON.stringify({ autentique_status: "recusado" }) });
    }
    return json({ ok: true, confirmado: true, assinado: false, recusado: conf.recusado });
  } catch (_e) {
    return json({ ok: false, error: "Erro inesperado." }, 200);
  }
});
