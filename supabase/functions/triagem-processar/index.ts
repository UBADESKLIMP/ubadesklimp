import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Caixa de triagem do WhatsApp: pega uma mensagem de cliente já gravada em triagem_mensagens,
// decide o tipo, deixa a resposta pronta (só quando a loja já sabe a resposta) e, se for lista de
// compras, monta o orçamento em rascunho usando a função ler-pedido-foto. NADA é enviado ao cliente:
// quem confere e responde é a pessoa do atendimento. Só entra com a chave interna (triagem_config).

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-triagem-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MODELO = "gemini-3.5-flash";

// Fatos que a loja já confirmou por escrito. Resposta fora disso vai para a pessoa, nunca é inventada.
const FATOS = `- A loja funciona normalmente no fim do ano; fecha só em 25/12 e 01/01.
- O pagamento (Pix) costuma ser pedido só depois da separação dos itens.
- Entrega: dá para dizer que vamos fazer o possível para encaixar na próxima rota, sem prometer dia nem hora.
- Orçamento: a loja monta o pedido/orçamento e manda "para aprovação".`;

// A IA falha de vez em quando na primeira tentativa (resposta vazia ou JSON cortado): tenta até 3 vezes.
const gemini = async (prompt: string, chaves: string[]) => {
  let erro: unknown;
  for (let k = 0; k < 3; k++) {
    try { return await geminiUma(prompt, chaves); } catch (e) { erro = e; if (String(e).includes("cota")) break; }
  }
  throw erro;
};

const geminiUma = async (prompt: string, chaves: string[]) => {
  for (const chave of chaves) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELO}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": chave, "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 2048, thinkingConfig: { thinkingLevel: "minimal" } },
      }),
    });
    if (r.status === 429) continue;
    if (!r.ok) throw new Error(`Gemini ${r.status}`);
    const c = (await r.json()).candidates?.[0];
    const t = (c?.content?.parts || []).find((p: { text?: string; thought?: boolean }) => typeof p.text === "string" && !p.thought)?.text;
    if (!t) throw new Error("IA sem texto");
    const m = t.match(/\{[\s\S]*\}/);
    return JSON.parse(m ? m[0] : t);
  }
  throw new Error("cota");
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const token = req.headers.get("x-triagem-token") ?? "";
  const { data: cfg } = await admin.from("triagem_config").select("valor").eq("chave", "token").maybeSingle();
  if (!token || !cfg || cfg.valor !== token) return json({ error: "Não autenticado" }, 401);

  const body = await req.json().catch(() => null);
  const id = typeof body?.mensagemId === "string" ? body.mensagemId : "";
  const { data: msg } = await admin.from("triagem_mensagens").select("*").eq("id", id).maybeSingle();
  if (!msg) return json({ error: "Mensagem não encontrada" }, 404);
  if (msg.status !== "novo") return json({ ok: true, status: msg.status });

  const gravar = async (campos: Record<string, unknown>) => {
    await admin.from("triagem_mensagens").update(campos).eq("id", id);
    return json({ ok: true, ...campos });
  };

  const texto = (msg.texto ?? "").trim();
  if (!texto) {
    const por = msg.tipo === "audio" ? "Áudio: precisa ouvir." : msg.tipo === "foto" ? "Foto sem texto lido: precisa olhar." : "Sem texto para ler.";
    return await gravar({ status: "precisa_voce", motivo: por });
  }

  try {
    const chaves = [Deno.env.get("GEMINI_API_KEY"), Deno.env.get("GEMINI_API_KEY_2")].filter((k): k is string => Boolean(k));
    const hora = Number(new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" }).format(new Date()));
    const saudacao = hora < 12 ? "Olá, bom dia! Tudo bem?" : hora < 18 ? "Olá, boa tarde! Tudo bem?" : "Olá, boa noite! Tudo bem?";

    const c = await gemini(
      `Você é o atendimento de uma loja de limpeza, descartáveis e piscina em Ubatuba (Ubadesklimp). Leia a mensagem de um cliente no WhatsApp e responda APENAS com JSON:\n` +
        `{"categoria": "orcamento"|"pergunta"|"troca"|"financeiro"|"entrega"|"confirmacao"|"agradecimento"|"outro", "resposta": "<texto curto e educado para enviar ao cliente, ou \\"\\">", "motivo": "<por que precisa de uma pessoa, ou \\"\\">", "produto": "<só o nome do produto sobre o qual o cliente pergunta ou quer trocar, sem saudação; ou \\"\\">"}\n` +
        `- "orcamento": o cliente lista produtos para comprar/orçar.\n- "pergunta": dúvida geral (horário, entrega, recesso, pagamento, se tem um produto).\n` +
        `- "troca": produto em falta ou troca de marca/item.\n- "financeiro": boleto, nota fiscal, pagamento, cobrança.\n- "entrega": onde está o pedido, horário do motorista.\n- "confirmacao": o cliente aprova/autoriza/confirma um orçamento ou pedido ("autorizado", "confirmado", "pode entregar").\n- "agradecimento": só agradece, cumprimenta ou encerra ("obrigada", "imagina", "ok", "joia") sem pedir nada.\n` +
        `Em "resposta" escreva SÓ quando a resposta estiver nos fatos abaixo; comece com "${saudacao}". Para "orcamento" a resposta é: "${saudacao} Logo estarei realizando o seu pedido/orçamento, só um momento".\n` +
        `NUNCA invente preço, desconto, prazo, estoque ou horário de funcionamento. Se não está nos fatos, deixe "resposta" vazia e explique em "motivo".\n\nFatos da loja:\n${FATOS}\n\nMensagem do cliente:\n${texto.slice(0, 3000)}`,
      chaves,
    );
    if (c?.categoria === "agradecimento") {
      return await gravar({ categoria: "outro", status: "precisa_voce", motivo: "Só agradecimento ou encerramento: responda se quiser agradecer de um jeito especial." });
    }
    if (c?.categoria === "confirmacao") {
      return await gravar({ categoria: "outro", status: "precisa_voce", motivo: "O cliente confirmou ou autorizou: seguir com o pedido." });
    }
    const categoria = ["orcamento", "pergunta", "troca", "financeiro", "entrega", "outro"].includes(c?.categoria) ? c.categoria : "outro";
    const resposta = typeof c?.resposta === "string" ? c.resposta.trim() : "";
    const motivo = typeof c?.motivo === "string" ? c.motivo.trim() : "";

    if (categoria === "orcamento") {
      const r = await fetch(`${url}/functions/v1/ler-pedido-foto`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-triagem-token": token },
        body: JSON.stringify({ empresaId: msg.empresa_id, texto }),
      });
      const lido = r.ok ? await r.json() : null;
      // Sem leitura da IA, o rascunho sai com uma linha por pedaço do texto, todas em dúvida, para a Marianna só ajustar.
      const lidoItens = lido?.itens?.length ? lido.itens : texto.split(/\n|,|;|\.(?=\s)/).map((s: string) => s.trim()).filter((s: string) => /\d/.test(s) && s.length > 3).slice(0, 30).map((s: string) => ({
        pedido: s, quantidade: Number(s.match(/^\D*(\d+)/)?.[1] ?? 1) || 1, unidade_pedida: null, confianca: "baixa", nota: "Não achei o código; procure o produto", produto: null,
      }));
      const itens = lidoItens.map((l: {
        pedido: string; quantidade: number; unidade_pedida: string | null; confianca: string; nota: string;
        produto: { codigo: string; descr: string; unidade: string | null; vrvenda: number | null; saldo: number | null } | null;
      }) => {
        const p = l.produto;
        const conferir = !p || l.confianca !== "alta" || (p.saldo != null && p.saldo <= 0);
        return {
          codigo: p?.codigo,
          descricao: (p ? p.descr : l.pedido).toUpperCase(),
          unidade: (p?.unidade ?? l.unidade_pedida ?? "UN").toUpperCase(),
          quantidade: l.quantidade,
          valor_unitario: p?.vrvenda != null ? Math.round(p.vrvenda * 100) / 100 : null,
          conferir,
          nota: conferir ? [`Cliente pediu: ${l.pedido}`, l.nota, p && p.saldo != null && p.saldo <= 0 ? "Sem saldo no estoque" : ""].filter(Boolean).join(" · ") : "",
        };
      });
      if (itens.length === 0) {
        return await gravar({ categoria, status: "precisa_voce", motivo: "Parece lista de compras, mas não consegui montar o orçamento. Confira a mensagem.", resposta_sugerida: resposta || null });
      }
      const total = itens.reduce((s: number, i: { valor_unitario: number | null; quantidade: number }) => s + (i.valor_unitario != null ? i.valor_unitario * i.quantidade : 0), 0);
      const { data: orc } = await admin
        .from("orcamentos")
        .insert({ empresa_id: msg.empresa_id, cliente_nome: msg.contato, origem: "WhatsApp (triagem)", itens, total, situacao: "rascunho" })
        .select("id")
        .single();
      const duvidas = itens.filter((i: { conferir: boolean }) => i.conferir).length;
      return await gravar({
        categoria, status: "pronto", orcamento_id: orc?.id ?? null, resposta_sugerida: resposta || null,
        motivo: `Orçamento montado com ${itens.length} itens${duvidas ? `, ${duvidas} em dúvida (marcados)` : ""}.`,
      });
    }

    if (resposta) return await gravar({ categoria, status: "pronto", resposta_sugerida: resposta, motivo: null });
    // Pergunta de produto ("vocês têm X?"): deixa para a pessoa o que o ERP tem (só informação, não vai ao cliente).
    let dica = "";
    if (categoria === "pergunta" || categoria === "troca") {
      const { data: cand } = await admin.rpc("erp_produto_candidatos", {
        p_empresa_id: msg.empresa_id, p_texto: (typeof c?.produto === "string" && c.produto.trim() ? c.produto : texto).normalize("NFD").replace(/[̀-ͯ]/g, "").slice(0, 200), p_limite: 3,
      });
      const lista = ((cand ?? []) as Array<{ descr: string; saldo: number | null; vrvenda: number | null }>)
        .map((p) => `${p.descr} (saldo ${p.saldo ?? "?"}${p.vrvenda != null ? `, R$ ${p.vrvenda.toFixed(2).replace(".", ",")}` : ""})`);
      if (lista.length) dica = ` No ERP: ${lista.join("; ")}.`;
    }
    return await gravar({ categoria, status: "precisa_voce", motivo: (motivo || "Precisa de uma pessoa para responder.") + dica });
  } catch (e) {
    console.error("triagem-processar:", e);
    return await gravar({ status: "precisa_voce", motivo: "A IA não conseguiu ler esta mensagem. Responda na mão." });
  }
});
