// Código que roda DENTRO da página do WhatsApp Web (injetado pelo background via debugger). Só lê a tela.
const PAGINA_JS = String.raw`(() => {
  const SKIP = /\(você\)|Letícia Campos|Henrique Motorista|Vitoria Fernaine|Ubadesk estoque/i;
  const linhas = () => [...document.querySelectorAll('#pane-side [role=row]')];
  const nomeDe = (r) => (r.querySelector('span[title]')?.getAttribute('title') || '').trim();
  window.__tri = {
    topo() { const p = document.querySelector('#pane-side'); if (p) p.scrollTop = 0; return true; },
    listar() {
      return linhas().map((r) => {
        const b = r.getBoundingClientRect();
        const t = r.innerText.replace(/\n+/g, ' | ');
        const hora = (t.match(/(\d\d:\d\d)/) || [])[1] || '';
        const previa = (t.split(hora)[1] || '').replace(/^[ |]+/, '');
        const nome = nomeDe(r);
        const grupo = /^[^:|]{1,40}: /.test(previa) && !/^Você:/.test(previa);
        return {
          nome, hora, previa: previa.slice(0, 80), x: Math.round(b.left + 120), y: Math.round(b.top + b.height / 2),
          visivel: b.height > 0 && b.top >= 0 && b.bottom <= innerHeight,
          naoLida: /não lida/i.test(t), pular: SKIP.test(t) || grupo || !nome,
        };
      }).sort((a, b) => a.y - b.y);
    },
    ler() {
      const rows = [...document.querySelectorAll('[role=row]')].filter((r) => !r.closest('#pane-side'));
      const m = rows.map((r) => {
        const t = r.innerText.replace(/\n+/g, ' | ').trim();
        const ic = [...r.querySelectorAll('[data-icon]')].map((i) => i.dataset.icon);
        const ar = [...r.querySelectorAll('[aria-label]')].map((i) => i.getAttribute('aria-label')).join('~');
        const out = /^Você( \||:)/.test(t) || ic.includes('tail-out') || /(^|~)Você:/.test(ar) || /(Lida|Entregue|Enviada|Pendente)(~|$)/.test(ar) || ic.some((i) => /^msg-(dbl)?check|msg-time/.test(i));
        return {
          out, t,
          a: ic.some((i) => /audio|ptt/.test(i)) || /^\d+:\d\d(\s\|\s1,5×)?/.test(t),
          i: ic.some((i) => /image|media/.test(i)) || !!r.querySelector('img[src^="blob"]'),
          d: ic.some((i) => /document/.test(i)),
          h: (t.match(/(\d\d:\d\d)\s*$/) || [])[1],
        };
      }).filter((x) => x.h);
      const tr = [];
      for (let k = m.length - 1; k >= 0 && !m[k].out; k--) tr.unshift(m[k]);
      return tr.map((x) => ({ t: x.t.slice(0, 400), a: x.a, i: x.i, d: x.d, h: x.h }));
    },
    pos(nome) { const r = linhas().find((x) => nomeDe(x) === nome); if (!r) return null; r.scrollIntoView({ block: 'center' }); const b = r.getBoundingClientRect(); return { x: Math.round(b.left + 120), y: Math.round(b.top + b.height / 2) }; },
    bolinha(nome) { const r = linhas().find((x) => nomeDe(x) === nome); return !!r && /não lida/i.test(r.innerText); },
    menuNaoLida() { const el = [...document.querySelectorAll('span,div')].find((e) => e.children.length === 0 && /^Marcar como não lida$/.test(e.textContent.trim())); if (!el) return false; (el.closest('[role=menuitem],li,[role=button]') || el).click(); return true; },
  };
  return true;
})()`;
