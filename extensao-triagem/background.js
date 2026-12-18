// Triagem WhatsApp Ubadesklimp: atende o botão "Puxar mensagens" (e 3 varreduras por dia) sozinha.
// Lê o WhatsApp Web com cliques de verdade (chrome.debugger), manda para a Caixa de triagem e devolve a bolinha
// de "não lida" nas conversas que abriu. NUNCA digita nem envia mensagem a cliente.
importScripts('config.js', 'pagina.js');

const BASE = 'https://ccrucholgsffichvzbpz.supabase.co/functions/v1/';
const HORARIOS = [[8, 0], [12, 40], [13, 48]]; // seg a sáb
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (fn, body) =>
  fetch(BASE + fn, { method: 'POST', headers: { 'content-type': 'application/json', 'x-triagem-token': CFG.token }, body: JSON.stringify(body) }).then((r) => r.json());

let ocupado = false;
chrome.alarms.create('vigia', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async () => {
  if (ocupado) return;
  try {
    const { pedidas } = await api('triagem-receber', { acao: 'fila' });
    if (pedidas?.length) return await varrer(pedidas[0].id);
    const agora = new Date();
    if (agora.getDay() === 0) return;
    for (const [h, m] of HORARIOS) {
      const passou = agora.getHours() * 60 + agora.getMinutes() - (h * 60 + m);
      const chave = `feito_${agora.toLocaleDateString('sv-SE')}_${h}:${m}`;
      if (passou >= 0 && passou < 15 && !(await chrome.storage.local.get(chave))[chave]) {
        await chrome.storage.local.set({ [chave]: true });
        return await varrer(null);
      }
    }
  } catch (e) {
    console.warn('vigia:', e);
  }
});

const cdp = (t, metodo, p) => chrome.debugger.sendCommand({ tabId: t }, metodo, p);
const av = async (t, js) => (await cdp(t, 'Runtime.evaluate', { expression: js, returnByValue: true, awaitPromise: true })).result?.value;
const clicar = async (t, x, y, botao = 'left') => {
  await cdp(t, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  for (const type of ['mousePressed', 'mouseReleased']) await cdp(t, 'Input.dispatchMouseEvent', { type, x, y, button: botao, clickCount: 1 });
};
const escape = async (t) => {
  for (const type of ['keyDown', 'keyUp']) await cdp(t, 'Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
};
const limpa = (t) => t.replace(/\s*\|?\s*\d\d:\d\d\s*$/, '').replace(/^Encaminhada \| /, '').trim();

async function varrer(idPedido) {
  ocupado = true;
  let criou = false, tabId = null, vid = null;
  try {
    vid = (await api('triagem-receber', { acao: 'iniciar', id: idPedido })).id;
    let [tab] = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
    if (!tab) { tab = await chrome.tabs.create({ url: 'https://web.whatsapp.com/', active: true }); criou = true; await esperar(25000); }
    tabId = tab.id;
    await chrome.tabs.update(tabId, { active: true }); // o WhatsApp só desenha a lista numa aba à vista
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    await chrome.debugger.attach({ tabId }, '1.3');
    await av(tabId, PAGINA_JS);
    await av(tabId, 'window.__tri.topo()');
    await esperar(800);

    const hoje = new Date().toLocaleDateString('sv-SE');
    const { chaves } = await api('triagem-receber', { acao: 'conhecidos' });
    const conhecidos = new Set(chaves);
    // Espera a lista do WhatsApp aparecer (aba nova demora) e lê todas as linhas que estiverem montadas.
    let todas = [];
    for (let k = 0; k < 20 && todas.length === 0; k++) { todas = (await av(tabId, 'window.__tri.listar()')) ?? []; if (!todas.length) await esperar(2000); }
    const candidatas = todas
      .filter((l) => l.naoLida && !l.pular && !conhecidos.has(`${l.nome}|${hoje} ${l.hora}`))
      .slice(0, 15);
    const diag = todas.length ? '' : ' | tela: ' + String(await av(tabId, "document.title + ' | ' + location.href + ' | vis=' + document.visibilityState + ' | ' + (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').slice(0, 100)")).slice(0, 220);
    const vistas = `${todas.length} linhas, ${todas.filter((l) => l.naoLida).length} com bolinha, ${todas.filter((l) => l.naoLida && l.pular).length} puladas, ${todas.filter((l) => l.naoLida && conhecidos.has(`${l.nome}|${hoje} ${l.hora}`)).length} já na Caixa${diag}`;

    const abertas = [], mensagens = [];
    for (const l of candidatas) {
      const p = await av(tabId, `window.__tri.pos(${JSON.stringify(l.nome)})`);
      if (!p) continue;
      await clicar(tabId, p.x, p.y);
      await esperar(3000);
      const m = await av(tabId, 'window.__tri.ler()');
      abertas.push(l.nome);
      if (!m?.length) continue;
      const soTexto = m.filter((x) => !x.a && !x.i && !x.d).map((x) => limpa(x.t)).filter(Boolean);
      const tipo = m.some((x) => x.a) ? 'audio' : m.some((x) => x.i) ? 'foto' : m.some((x) => x.d) ? 'documento' : 'texto';
      mensagens.push({
        contato: l.nome, chave: `${l.nome}|${hoje} ${l.hora}`,
        // linha sem HH:MM (ex.: "Ontem") dava Invalid time value e derrubava a varredura toda
        recebida_em: (l.hora ? new Date(`${hoje}T${l.hora}:00`) : new Date()).toISOString(),
        tipo, texto: (tipo === 'texto' ? '' : `[${tipo}] `) + soTexto.join('\n'),
      });
    }

    // Devolve a bolinha de "não lida" em tudo que abriu (era assim que a Marianna sabe o que falta).
    await escape(tabId);
    await esperar(800);
    for (const nome of abertas) {
      for (let k = 0; k < 3; k++) {
        const p = await av(tabId, `window.__tri.pos(${JSON.stringify(nome)})`);
        if (!p) break;
        await clicar(tabId, p.x, p.y, 'right');
        await esperar(1000);
        await av(tabId, 'window.__tri.menuNaoLida()');
        await esperar(1000);
        if (await av(tabId, `window.__tri.bolinha(${JSON.stringify(nome)})`)) break;
        await escape(tabId);
      }
    }

    const { ids } = await api('triagem-receber', { acao: 'inserir', mensagens });
    for (const id of ids ?? []) {
      for (let k = 0; k < 3; k++) {
        try {
          const r = await fetch(BASE + 'triagem-processar', { method: 'POST', headers: { 'content-type': 'application/json', 'x-triagem-token': CFG.token }, body: JSON.stringify({ mensagemId: id }) });
          if ((await r.text()).length) break;
        } catch { /* tenta de novo */ }
      }
    }
    await api('triagem-receber', { acao: 'fechar', id: vid, resumo: `Extensão: ${abertas.length} conversas lidas, ${ids?.length ?? 0} novas na Caixa (${vistas}).` });
  } catch (e) {
    console.warn('varredura:', e);
    if (vid) await api('triagem-receber', { acao: 'fechar', id: vid, resumo: `Extensão: erro (${String(e).slice(0, 120)}).` }).catch(() => {});
  } finally {
    if (tabId != null) { await chrome.debugger.detach({ tabId }).catch(() => {}); if (criou) await chrome.tabs.remove(tabId).catch(() => {}); }
    ocupado = false;
  }
}
