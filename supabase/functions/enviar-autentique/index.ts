import { usuarioChamador } from "./_auth.ts";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function limparTelefone(numero: string) {
  let limpo = String(numero || "").replace(/\D/g, "");

  if (!limpo) return "";

  // Remove zeros no começo, caso venha 055...
  limpo = limpo.replace(/^0+/, "");

  /*
    Regras:
    - Se vier 55 99999-9999, isso é DDD 55 + número.
      Então vira 55 + 55 + número.
    - Se já vier 55 55 99999-9999, mantém.
    - Formato final esperado: 55 + DDD + número
      Exemplo DDD 55: 5555999999999
  */

  // Veio como DDD + número: 10 ou 11 dígitos
  if (limpo.length === 10 || limpo.length === 11) {
    limpo = "55" + limpo;
  }

  // Veio como Brasil + DDD + número: 12 ou 13 dígitos
  if ((limpo.length === 12 || limpo.length === 13) && limpo.startsWith("55")) {
    return limpo;
  }

  return limpo;
}

function limparTextoPdf(texto: unknown) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/[()\\]/g, "\\$&");
}

function formatarDataBR(data: unknown) {
  if (!data) return "Nao informado";

  const texto = String(data);

  if (!texto.includes("-")) return texto;

  const partes = texto.split("-");

  if (partes.length !== 3) return texto;

  return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

 function criarPdfTermo(portabilidade: any) {
  const dataAtual = new Date().toLocaleDateString("pt-BR");

  const linhas = [
    "TERMO DE SOLICITACAO DE PORTABILIDADE - TELEFONIA FIXA",
    "",
    "DADOS DO SOLICITANTE",
    `Nome completo: ${portabilidade.nome_titular || "Nao informado"}`,
    `CPF/CNPJ: ${portabilidade.cpf_cnpj || "Nao informado"}`,
    `Endereco: ${portabilidade.endereco || "Nao informado"}`,
    `Cidade: ${portabilidade.cidade || "Nao informado"}    Estado: ${portabilidade.estado || "Nao informado"}`,
    "",
    "DADOS DA LINHA",
    `Numero a ser portado: ${portabilidade.numero_linha || "Nao informado"}`,
    `Operadora atual: ${portabilidade.operadora_atual || "Nao informado"}`,
    `Data prevista da portabilidade: ${formatarDataBR(portabilidade.data_prevista_portabilidade)}`,
    "",
    "DADOS DA PRESTADORA",
    "Empresa: VIATEC TELECOMUNICACOES LTDA",
    "CNPJ: 10.356.869/0001-27",
    "",
    "1. SOLICITACAO E AUTORIZACAO",
    "O solicitante autoriza a portabilidade do numero informado para a",
    "prestadora acima, conforme regulamentacao da Anatel.",
    "",
    "2. CIENCIA DO PROCESSO",
    "Declara estar ciente de que a linha sera cancelada na operadora atual,",
    "podendo haver interrupcao temporaria do servico. Creditos e beneficios",
    "nao serao transferidos. Pendencias com a operadora anterior sao de",
    "responsabilidade do solicitante.",
    "",
    "3. PRAZOS E CANCELAMENTO",
    "O solicitante pode cancelar a solicitacao em ate 2 dias uteis apos a",
    "assinatura. Apos esse prazo, a portabilidade podera ser concluida.",
    "",
    "4. CONCLUSAO",
    "Apos concluida, a linha sera ativada na nova operadora e desativada",
    "na anterior.",
    "",
    "5. DISPOSICOES GERAIS",
    "A portabilidade nao implica fidelidade automatica, sendo qualquer vinculo",
    "sujeito a contrato especifico.",
    "",
    `Local e data: ${portabilidade.cidade || "Nao informado"}/${portabilidade.estado || ""}, ${dataAtual}`,
    "",
    "Assinatura do solicitante:",
    "Assinatura realizada eletronicamente pela plataforma Autentique.",
  ];

  const conteudoTexto = linhas
    .map((linha, index) => {
      const y = 790 - index * 18;
      return `BT /F1 10 Tf 50 ${y} Td (${limparTextoPdf(linha)}) Tj ET`;
    })
    .join("\n");

  const stream = conteudoTexto;

  const objetos = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj",
    "4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    `5 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];

  for (const obj of objetos) {
    offsets.push(pdf.length);
    pdf += obj + "\n";
  }

  const xref = pdf.length;

  pdf += `xref\n0 ${objetos.length + 1}\n`;
  pdf += "0000000000 65535 f \n";

  for (let i = 1; i < offsets.length; i++) {
    pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }

  pdf += `trailer << /Root 1 0 R /Size ${objetos.length + 1} >>\n`;
  pdf += `startxref\n${xref}\n%%EOF`;

  return new Blob([pdf], { type: "application/pdf" });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    if (req.method !== "POST") {
      return jsonResponse({ error: "Metodo nao permitido." }, 405);
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const AUTENTIQUE_TOKEN = Deno.env.get("AUTENTIQUE_TOKEN");

    if (!SUPABASE_URL) {
      return jsonResponse({ error: "SUPABASE_URL nao encontrado." }, 500);
    }

    if (!SUPABASE_SERVICE_ROLE_KEY) {
      return jsonResponse({ error: "SUPABASE_SERVICE_ROLE_KEY nao encontrado." }, 500);
    }

    if (!AUTENTIQUE_TOKEN) {
      return jsonResponse({ error: "AUTENTIQUE_TOKEN nao encontrado." }, 500);
    }

    const chamador = await usuarioChamador(req, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    if (!chamador) {
      return jsonResponse({ error: "Faça login novamente." }, 401);
    }

    const body = await req.json();
    const id = body?.id;

    if (!id) {
      return jsonResponse({ error: "ID da portabilidade nao informado." }, 400);
    }

    const buscarResp = await fetch(
      `${SUPABASE_URL}/rest/v1/portabilidades?id=eq.${encodeURIComponent(id)}&select=*`,
      {
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    );

    if (!buscarResp.ok) {
      const erro = await buscarResp.text();
      return jsonResponse(
        {
          error: "Erro ao buscar portabilidade.",
          detalhe: erro,
        },
        500
      );
    }

    const registros = await buscarResp.json();
    const portabilidade = registros?.[0];

    if (!portabilidade) {
      return jsonResponse({ error: "Portabilidade nao encontrada." }, 404);
    }

    if (chamador.perfil !== "admin" && portabilidade.atendente_id !== chamador.id) {
      return jsonResponse({ error: "Sem permissão para esta solicitação." }, 403);
    }

   if (portabilidade.autentique_document_id) {
  return jsonResponse({
    ok: true,
    ja_enviado: true,
    message: "Este termo já foi enviado para a Autentique.",
    document_id: portabilidade.autentique_document_id,
    assinatura_url: portabilidade.autentique_assinatura_url,
    documento_url: portabilidade.autentique_documento_url,
  });
}

    const telefone = limparTelefone(portabilidade.whatsapp_cliente);

    if (!telefone) {
      return jsonResponse(
        {
          error: "Cliente sem WhatsApp cadastrado. Cadastre o WhatsApp antes de enviar para Autentique.",
        },
        400
      );
    }

    if (!/^55\d{10,11}$/.test(telefone)) {
      return jsonResponse(
        {
          error: "WhatsApp do cliente inválido para Autentique.",
          detalhe: `Número recebido: ${portabilidade.whatsapp_cliente || "vazio"} | Número tratado: ${telefone}. Use código do Brasil + DDD + número. Exemplo para DDD 55: 5555999999999.`,
        },
        400
      );
    }

    const pdfBlob = criarPdfTermo(portabilidade);

    const nomeDocumento = `Termo de Portabilidade - ${portabilidade.nome_titular || "Cliente"}`;

    const mutation = `
      mutation CreateDocumentMutation($document: DocumentInput!, $signers: [SignerInput!]!, $file: Upload!) {
        createDocument(document: $document, signers: $signers, file: $file) {
          id
          name
          created_at
          signatures {
            public_id
            name
            email
            delivery_method
            action {
              name
            }
            link {
              short_link
            }
          }
        }
      }
    `;

    const variables = {
      document: {
        name: nomeDocumento,
        message: "Termo de solicitacao de portabilidade fixa ViaTec.",
        locale: {
          country: "BR",
          language: "pt-BR",
          timezone: "America/Sao_Paulo",
          date_format: "DD_MM_YYYY",
        },
      },
signers: [
  {
    name: portabilidade.nome_titular || "Cliente",
    delivery_method: "DELIVERY_METHOD_LINK",
    action: "SIGN",
    positions: [
      {
        x: "10.0",
        y: "88.0",
        z: 1,
        element: "SIGNATURE",
      },
    ],
  },
],
file: null,
    };

    const formData = new FormData();

    formData.append(
      "operations",
      JSON.stringify({
        query: mutation,
        variables,
      })
    );

    formData.append(
      "map",
      JSON.stringify({
        file: ["variables.file"],
      })
    );

    formData.append("file", pdfBlob, `termo-portabilidade-${id}.pdf`);

    const autentiqueResp = await fetch("https://api.autentique.com.br/v2/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${AUTENTIQUE_TOKEN}`,
      },
      body: formData,
    });

    const autentiqueJson = await autentiqueResp.json();

    if (!autentiqueResp.ok || autentiqueJson.errors) {
      return jsonResponse(
        {
          error: "Erro ao enviar documento para Autentique.",
          detalhe: autentiqueJson,
        },
        500
      );
    }

const documento = autentiqueJson?.data?.createDocument;
const assinaturas = documento?.signatures || [];

// Pega a assinatura correta: a do cliente/signatário com ação SIGN
const assinatura =
  assinaturas.find((s: any) => {
    return (
      s?.public_id &&
      (
        s?.delivery_method === "DELIVERY_METHOD_LINK" ||
        s?.delivery_method?.name === "DELIVERY_METHOD_LINK"
      )
    );
  }) ||
  assinaturas.find((s: any) => {
    return s?.public_id && s?.name === (portabilidade.nome_titular || "Cliente");
  }) ||
  assinaturas.find((s: any) => {
    return s?.public_id;
  });

let linkAssinatura = assinatura?.link?.short_link || null;

if (!assinatura?.public_id) {
  return jsonResponse(
    {
      error: "Documento criado, mas não foi encontrado o public_id do signatário.",
      detalhe: documento,
      document_id: documento?.id,
    },
    500
  );
}
if (!linkAssinatura) {
  const linkMutation = `
    mutation CreateLinkToSignatureMutation($public_id: UUID!) {
      createLinkToSignature(public_id: $public_id) {
        short_link
      }
    }
  `;

  const linkResp = await fetch("https://api.autentique.com.br/v2/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${AUTENTIQUE_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: linkMutation,
      variables: {
        public_id: assinatura.public_id,
      },
    }),
  });

  const linkJson = await linkResp.json();

  if (!linkResp.ok || linkJson.errors) {
    return jsonResponse(
      {
        error: "Documento criado, mas não foi possível gerar o link de assinatura.",
        detalhe: linkJson,
        document_id: documento?.id,
        assinatura_public_id: assinatura?.public_id,
      },
      500
    );
  }

  linkAssinatura = linkJson?.data?.createLinkToSignature?.short_link || null;
}


    const atualizarResp = await fetch(
      `${SUPABASE_URL}/rest/v1/portabilidades?id=eq.${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: JSON.stringify({
          autentique_document_id: documento?.id || null,
          autentique_status: "enviado",
          autentique_assinatura_url: linkAssinatura,
          autentique_documento_url: linkAssinatura,
          autentique_enviado_em: new Date().toISOString(),
          assinatura_tipo: "autentique",
        }),
      }
    );

    if (!atualizarResp.ok) {
      const erro = await atualizarResp.text();

      return jsonResponse(
        {
          error: "Documento criado na Autentique, mas deu erro ao atualizar Supabase.",
          detalhe: erro,
          document_id: documento?.id,
          assinatura_url: linkAssinatura,
        },
        500
      );
    }

    return jsonResponse({
      ok: true,
      message: "Documento enviado para Autentique com sucesso.",
      document_id: documento?.id,
      assinatura_url: linkAssinatura,
      documento_url: linkAssinatura,
      telefone_usado: telefone,
    });
  } catch (error) {
    return jsonResponse(
      {
        error: "Erro inesperado na Edge Function.",
        detalhe: String(error?.message || error),
      },
      500
    );
  }
});