/* Mapa FTTH Pro - equipe: login, perfis e mapa compartilhado.
   Só liga quando o app vem do servidor da empresa (o servidor marca <html data-servidor>).
   No GitHub Pages nada disto roda e os dados continuam só no aparelho.

   Como sincroniza: `base` é a última versão recebida do servidor. O que está diferente dela no aparelho é
   alteração a enviar. Sem internet fica tudo guardado; na volta, baixa o que os outros fizeram, junta e envia. */
window.EQUIPE = !document.documentElement.dataset.servidor ? null : (() => {
  'use strict';
  const PERFIL = {admin: 'Administrador', interno: 'Interno', tecnico: 'Técnico de campo', consulta: 'Consulta'};
  const PERFIL_D = {admin: 'edita tudo e cuida dos usuários', interno: 'edita tudo no mapa', tecnico: 'edita o mapa, menos o POP/OLT', consulta: 'só vê'};
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  let X, eu = null, base = new Map(), desde = 0, epoca = '', pronto = false, parado = false;
  let rodando = null, denovo = false, estado = 'ok', ruins = new Map(), relogio = null, ultimaEdicao = 0, segurando = false, passoAntes = false;

  /* ---------- comparar e juntar ---------- */
  const limpa = v => typeof v === 'string' ? (v = v.replaceAll('\0', ''), v.toWellFormed ? v.toWellFormed() : v)
    : Array.isArray(v) ? v.map(limpa)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, limpa(v[k])])) : v;
  const canon = v => v === undefined ? undefined : JSON.stringify(limpa(v));
  const obj = v => v && typeof v === 'object' && !Array.isArray(v);
  const CHAVE = {fusoes: canon, notas: canon, fotos: x => x.id, placas: x => 's' + x.slot};
  function porChave(l, f) { const m = new Map(), n = {}; for (const x of l || []) { const k = f(x), q = n[k] = (n[k] || 0) + 1; m.set(k + '#' + q, x); } return m; }
  /* b = como era, l = neste aparelho, r = no servidor. Campos diferentes se somam; no mesmo campo vale o deste aparelho */
  function junta(b, l, r, nome) {
    if (l === undefined) return canon(b) === canon(r) ? undefined : r;
    if (r === undefined) return canon(b) === canon(l) ? undefined : l;
    const cb = canon(b), cl = canon(l), cr = canon(r);
    if (cl === cr || cb === cr) return l;
    if (cb === cl) return r;
    if (obj(l) && obj(r)) {
      const o = {}; for (const k of new Set([...Object.keys(r), ...Object.keys(l)])) { const v = junta(obj(b) ? b[k] : undefined, l[k], r[k], k); if (v !== undefined) o[k] = v; } return o;
    }
    if (CHAVE[nome] && Array.isArray(l) && Array.isArray(r)) {
      const f = CHAVE[nome], B = porChave(Array.isArray(b) ? b : [], f), L = porChave(l, f), R = porChave(r, f), o = [];
      for (const k of new Set([...R.keys(), ...L.keys()])) { if (B.has(k) && (!L.has(k) || !R.has(k))) continue; const v = junta(B.get(k), L.get(k), R.get(k)); if (v !== undefined) o.push(v); }
      return o;
    }
    return l;
  }
  function diferencas() {
    const itens = [], tem = new Set();
    for (const i of X.db.items) { tem.add(i.id); const c = canon(i); if (c !== base.get(i.id) && ruins.get(i.id) !== c) itens.push(c); }
    return {itens, apagar: [...base.keys()].filter(id => !tem.has(id))};
  }
  const pendentes = () => { const d = diferencas(); return d.itens.length + d.apagar.length; };

  /* traz as mudanças do servidor para o mapa aberto */
  function aplicar(r) {
    const rem = r.itens.slice(); let sumiu = 0, renomeou = [];
    if (r.tudo) { const v = new Set(rem.map(i => i.id)); for (const id of base.keys()) if (!v.has(id)) rem.push({id, apagado: true}); }
    const loc = new Map(X.db.items.map(i => [i.id, i])), tocou = new Set(), mortos = new Set(), chegou = [];
    const nomesBase = new Set(); for (const c of base.values()) { const i = JSON.parse(c); nomesBase.add(i.type + '|' + i.name); }
    for (const id of base.keys()) if (!loc.has(id)) mortos.add(id);
    const novosLoc = X.db.items.filter(i => !base.has(i.id));
    for (const i of rem) {
      const L = loc.get(i.id), B = base.get(i.id);
      if (i.apagado) {
        if (L) { if (B === undefined) continue; if (canon(L) !== B) sumiu++; loc.delete(i.id); tocou.add(i.id); mortos.add(i.id); }
        base.delete(i.id); continue;
      }
      if (!X.T[i.type]) continue;
      const n = X.norm(i), cr = canon(n);
      if (B === cr) continue;
      base.set(i.id, cr);
      if (!L) { if (B === undefined) { loc.set(i.id, n); tocou.add(i.id); chegou.push(n); } continue; }
      const cl = canon(L);
      if (cl === cr) continue;
      loc.set(i.id, cl === B ? n : junta(B === undefined ? undefined : JSON.parse(B), L, n)); tocou.add(i.id);
    }
    const itens = [...loc.values()];
    /* dois aparelhos criaram coisas diferentes com o mesmo nome: a daqui muda de nome (cabos de mesmo nome viram um só no app) */
    const novosNomes = new Set(chegou.map(i => i.type + '|' + i.name)), troca = {}, chegouId = new Set(chegou.map(i => i.id));
    X.db.items = itens;
    for (const l of novosLoc) {
      if (!loc.has(l.id) || chegouId.has(l.id) || base.has(l.id)) continue;
      const k = l.type + '|' + l.name; if (!novosNomes.has(k) || ((l.type === 'cabo' || l.type === 'drop') && nomesBase.has(k))) continue;
      if (!troca[k]) { let nn; if (/^[A-Z]+-\d+$/.test(l.name)) nn = X.nextName(l.type); else { let q = 2; do nn = `${l.name} (${q++})`; while (itens.some(i => i.name === nn)); } troca[k] = nn; renomeou.push(`${l.name} → ${nn}`); }
      l.name = troca[k];
    }
    /* sobras de elementos apagados e pontas de cabo de caixas que outra pessoa mudou de lugar */
    for (const l of itens) {
      if (mortos.size) {
        if (mortos.has(l.from)) l.from = null; if (mortos.has(l.to)) l.to = null;
        for (const o of [l.props.ocup, l.props.ocupDist]) if (o) for (const k in o) if (mortos.has(o[k])) delete o[k];
      }
      if (l.coords && (l.from || l.to) && canon(l) !== base.get(l.id)) for (const [e, k] of [['from', 0], ['to', l.coords.length - 1]]) { const b = l[e] && loc.get(l[e]); if (b && b.lat != null) l.coords[k] = [b.lat, b.lng]; }
    }
    desde = r.rev; epoca = r.epoca;
    X.tocados(tocou); gravar(true);
    if (tocou.size || renomeou.length) X.render();
    if (sumiu) X.toast(`${sumiu} elemento${sumiu > 1 ? 's' : ''} que você mudou já tinha${sumiu > 1 ? 'm' : ''} sido apagado${sumiu > 1 ? 's' : ''} por outra pessoa`);
    else if (renomeou.length) X.toast('Nome já usado por outra pessoa: ' + renomeou.join(', '));
  }

  /* ---------- guardar no aparelho ---------- */
  let bP; const B = () => bP = bP || new Promise((ok, ko) => { const r = indexedDB.open('ftth-equipe', 1); r.onupgradeneeded = () => { r.result.createObjectStore('e'); r.result.createObjectStore('fotos'); }; r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  const tx = async (st, modo, f) => { const d = await B(); return new Promise((ok, ko) => { const t = d.transaction(st, modo), q = f(t); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => ko(t.error); }); };
  function gravar(comBase) {
    if (parado || !pronto) return;
    /* mapa e base vão juntos: se o app fechar no meio, os dois continuam combinando */
    const db = JSON.parse(JSON.stringify(X.db)), b = comBase && {base, desde, epoca, eu};
    return tx('e', 'readwrite', t => { const s = t.objectStore('e'); s.put(db, 'db'); if (b) s.put(b, 'base'); }).catch(() => X.toast('Não foi possível salvar no aparelho. Não feche o app antes de sincronizar'));
  }

  /* ---------- conversa com o servidor ---------- */
  async function api(m, rota, dados, ms = 60000) {
    let r; const bin = dados instanceof Blob;
    try { r = await fetch('api/' + rota, {method: m, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(ms), headers: dados && !bin ? {'Content-Type': 'application/json'} : {}, body: dados ? bin ? dados : JSON.stringify(dados) : undefined}); }
    catch (e) { throw Object.assign(new Error('Sem conexão com o servidor'), {cod: 0}); }
    if (r.ok && bin) return {};
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) throw Object.assign(new Error(j?.erro || 'O servidor não respondeu direito'), {cod: r.ok ? 502 : r.status, d: j || {}});
    return j;
  }
  function ocupado() {
    const a = document.activeElement, digitando = a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && a.closest('#panel') && Date.now() - ultimaEdicao < 20000;
    return !document.hidden && (segurando || digitando) || X.ocupado();
  }
  function setEu(u) {
    const mudou = !eu || eu.perfil !== u.perfil; eu = u; document.documentElement.dataset.perfil = u.perfil;
    if (mudou && pronto) { if (u.perfil === 'consulta') voltarBase(); gravar(true); X.render(); }
  }
  async function ciclo() {
    for (let n = 0; n < 6; n++) {
      const r = await api('GET', `rede?desde=${desde}&epoca=${epoca}`);
      setEu(r.eu);
      if (r.itens.length || r.tudo || r.rev !== desde) {
        if (ocupado()) return 'espera';
        const a = document.activeElement; if (a && a.closest('#panel')) a.blur(); // confirma o que foi digitado antes de redesenhar
        aplicar(r);
      }
      if (eu.perfil === 'consulta') return 'ok';
      const d = diferencas();
      if (!d.itens.length && !d.apagar.length) { await enviarFotos(); return ruins.size ? 'ruim' : 'ok'; }
      pinta('enviando');
      try {
        const g = await api('POST', 'rede', {desde, epoca, itens: d.itens.map(c => JSON.parse(c)), apagar: d.apagar}, 120000);
        for (const c of d.itens) base.set(JSON.parse(c).id, c);
        for (const id of d.apagar) base.delete(id);
        desde = g.rev; await gravar(true); n = 0; if (!pendentes()) { await enviarFotos(); return ruins.size ? 'ruim' : 'ok'; }
      } catch (e) {
        if (e.cod === 409) { await new Promise(ok => setTimeout(ok, 50 + Math.random() * 300)); continue; }
        if (e.cod === 422 && e.d.id) { const i = X.db.items.find(x => x.id === e.d.id); if (i) { ruins.set(i.id, canon(i)); X.toast('Não consegui enviar: ' + e.message); continue; } }
        throw e;
      }
    }
    return 'espera';
  }
  function sincronizar() {
    if (!pronto || parado) return Promise.resolve();
    if (rodando) { denovo = true; return rodando; }
    return rodando = (async () => {
      let e; try { e = await ciclo(); } catch (err) {
        e = err.cod === 0 ? 'fora' : 'erro';
        if (err.cod === 401) { e = 'login'; telaLogin(eu ? 'Sua sessão terminou. Entre de novo: o que você mudou está guardado.' : ''); }
        else if (err.d?.trocarSenha) { e = 'login'; telaSenha(true); }
        else if (e === 'erro') console.warn('sincronizar:', err);
      }
      rodando = null; pinta(e); clearTimeout(relogio);
      if (denovo) { denovo = false; return sincronizar(); }
      if (e !== 'login') relogio = setTimeout(() => document.hidden ? null : sincronizar(), e === 'espera' ? 2500 : e === 'ok' ? 8000 : 15000);
    })();
  }
  let sT; const logo = () => { clearTimeout(sT); sT = setTimeout(sincronizar, 700); };

  /* ---------- fotos ---------- */
  const paraBlob = u => { const [c, d] = u.split(','), s = atob(d), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new Blob([b], {type: /:(.*?);/.exec(c)?.[1] || 'image/jpeg'}); };
  const paraUrl = b => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(b); });
  const fotosPend = () => tx('fotos', 'readonly', t => t.objectStore('fotos').getAllKeys());
  async function fotoGuardada(id) { await tx('fotos', 'readwrite', t => t.objectStore('fotos').put(1, id)); logo(); }
  async function enviarFotos() {
    for (const id of await fotosPend()) {
      const u = await X.fotoLocal(id); if (typeof u === 'string' && u.startsWith('data:image/')) {
        try { await api('PUT', 'fotos/' + encodeURIComponent(id), paraBlob(u), 120000); } catch (e) { if (![404, 413, 415].includes(e.cod)) throw e; console.warn('foto recusada', id, e.message); }
      }
      await tx('fotos', 'readwrite', t => t.objectStore('fotos').delete(id));
    }
  }
  async function buscarFoto(id) {
    try { const r = await fetch('api/fotos/' + encodeURIComponent(id), {credentials: 'same-origin'}); if (!r.ok) return null; const u = await paraUrl(await r.blob()); X.fotoGuardar(id, u).catch(() => {}); return u; } catch (e) { return null; }
  }

  /* ---------- perfis ---------- */
  function voltarBase() { X.db.items = [...base.values()].map(c => JSON.parse(c)); X.soltarEdicao(); }
  const popsMudaram = () => { const v = new Set(); for (const i of X.db.items) if (i.type === 'pop') { v.add(i.id); if (canon(i) !== base.get(i.id)) return true; } for (const [id, c] of base) if (!v.has(id) && c.includes('"type":"pop"') && JSON.parse(c).type === 'pop') return true; return false; };
  function salvar() {
    if (!pronto || parado) return;
    const passo = passoAntes; passoAntes = false;
    if (eu.perfil === 'consulta') { if (pendentes()) { voltarBase(); setTimeout(X.render); X.toast('Seu perfil é só de consulta: nada foi alterado'); } return gravar(); }
    if (eu.perfil === 'tecnico' && popsMudaram()) {
      if (!(passo && X.voltarPasso()) || popsMudaram()) { // desfaz a ação inteira; se não der, só o POP
        const pops = [...base.values()].map(c => JSON.parse(c)).filter(i => i.type === 'pop'); X.db.items = [...pops, ...X.db.items.filter(i => i.type !== 'pop')];
      }
      X.soltarEdicao(); setTimeout(X.render); X.toast('Só administrador ou interno pode mexer no POP/OLT');
    }
    gravar(); pinta('enviando'); logo();
  }

  /* ---------- telas ---------- */
  document.head.insertAdjacentHTML('beforeend', `<style>
#eqTela{position:fixed;inset:0;z-index:5000;background:var(--bg);overflow:auto;display:grid;place-items:center;padding:max(16px,env(safe-area-inset-top,0px)) 16px 16px}
#eqTela.cx{background:rgba(8,16,28,.55)}
.eqc{width:min(400px,100%);background:var(--bg);border-radius:14px}#eqTela.cx .eqc{padding:18px;border:1px solid var(--line);width:min(520px,100%)}
.eqc h2{margin:0 0 4px;font-size:22px}.eqc h3{margin:18px 0 8px;font-size:15px}.eqc p{margin:0 0 14px}.eqc form{display:grid}.eqc .btn{height:44px}.eqc .btn.sm{height:34px}
.eqe{color:var(--warn);font-weight:600;min-height:0}.eqe:empty{display:none}.eqtop{display:flex;align-items:start;gap:8px}.eqtop>div{flex:1}
.equ{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 8px;align-items:center;padding:10px 0;border-top:1px solid var(--line)}.equ select{border:1px solid var(--line);background:var(--bg);border-radius:8px;padding:6px 8px;font-size:15px}.equ .btns{grid-column:1/-1}.equ.off{opacity:.6}
.eqs{padding:10px 12px;border-radius:8px;background:color-mix(in srgb,var(--sel) 18%,var(--bg));margin:0 0 12px}.eqs code{font-size:18px;font-weight:700;user-select:all}
#bEq i{width:10px;height:10px;border-radius:50%;background:#94a3b8;flex:none}#bEq[data-e=ok] i{background:#22c55e}#bEq[data-e=enviando] i,#bEq[data-e=espera] i{background:#facc15}#bEq[data-e=fora] i{background:#fb923c}#bEq[data-e=erro] i,#bEq[data-e=ruim] i,#bEq[data-e=login] i{background:#ef4444}
@media(max-width:760px){header{gap:6px}header h1{font-size:16px;overflow:hidden;text-overflow:ellipsis}.hb{padding:0 8px}}
[data-perfil=consulta] #tools,[data-perfil=consulta] [data-a=del],[data-perfil=consulta] #panel label:has([data-foto-add]),[data-perfil=consulta] [data-nota],[data-perfil=tecnico] .tool[data-t=pop],[data-perfil=tecnico] [data-a=geoSave],[data-perfil=consulta] [data-a=geoSave]{display:none!important}
</style>`);
  const tela = document.createElement('div'); tela.id = 'eqTela';
  const abre = (h, caixa) => { tela.className = caixa ? 'cx' : ''; tela.innerHTML = `<div class="eqc" role="dialog" aria-modal="true">${h}</div>`; if (!tela.isConnected) document.body.append(tela); };
  const fecha = () => tela.remove();
  const campo = (n, l, t = 'text', ex = '') => `<div class="f"><label for="eq_${n}">${l}</label><input id="eq_${n}" name="${n}" type="${t}" required ${ex}></div>`;
  function form(f) { // formulário com aviso de erro e botão travado enquanto envia
    const el = tela.querySelector('form'), er = tela.querySelector('.eqe'), b = el.querySelector('[type=submit]');
    el.addEventListener('submit', async ev => { ev.preventDefault(); if (b.disabled) return; b.disabled = true; er.textContent = ''; try { await f(Object.fromEntries(new FormData(el))); } catch (e) { er.textContent = e.message; } b.disabled = false; });
    el.querySelector('input:not([readonly])')?.focus();
  }
  function telaLogin(msg) {
    abre(`<h2>Mapa FTTH Pro</h2><p class="mut">${esc(msg || 'Entre com o login que o administrador criou para você.')}</p><form>${campo('login', 'Login', 'text', 'autocomplete="username" autocapitalize="none" spellcheck="false"')}${campo('senha', 'Senha', 'password', 'autocomplete="current-password"')}<p class="eqe" role="alert"></p><button class="btn pri" type="submit">Entrar</button></form>`);
    form(async d => { const u = await api('POST', 'entrar', d); if (u.trocarSenha) { telaSenha(true, d.senha); return; } setEu(u); await entrar(); });
  }
  function telaSenha(obrig, atual) {
    abre(`<h2>${obrig ? 'Crie sua senha' : 'Trocar senha'}</h2><p class="mut">Use pelo menos 8 caracteres.${obrig ? ' A senha provisória deixa de valer.' : ''}</p><form>${atual ? '' : campo('atual', obrig ? 'Senha provisória' : 'Senha atual', 'password', 'autocomplete="current-password"')}${campo('nova', 'Senha nova', 'password', 'autocomplete="new-password" minlength="8"')}${campo('rep', 'Repita a senha nova', 'password', 'autocomplete="new-password"')}<p class="eqe" role="alert"></p><div class="btns"><button class="btn pri" type="submit">Salvar senha</button>${obrig ? '' : '<button class="btn" type="button" data-e="conta">Voltar</button>'}</div></form>`, !obrig);
    form(async d => { if (d.nova !== d.rep) throw new Error('As duas senhas novas estão diferentes'); setEu(await api('POST', 'senha', {atual: atual || d.atual, nova: d.nova})); if (obrig) await entrar(); else fecha(); X.toast('Senha trocada'); });
  }
  const TXT = {ok: 'Tudo sincronizado com a equipe', enviando: 'Enviando…', espera: 'Esperando você terminar a edição', fora: 'Sem conexão com o servidor. O que você mudar fica guardado e vai sozinho depois', erro: 'O servidor respondeu com erro. Vou tentar de novo', ruim: 'Um elemento não foi aceito pelo servidor. Edite ou apague', login: 'Entre de novo para sincronizar'};
  const CURTO = {ok: 'Sincronizado', enviando: 'Enviando…', espera: 'Editando', fora: 'Sem conexão', erro: 'Erro ao enviar', ruim: 'Verificar', login: 'Entrar'};
  function pinta(e) { estado = e || estado; const b = document.getElementById('bEq'); if (!b) return; b.dataset.e = estado; b.title = TXT[estado]; b.querySelector('.t').textContent = CURTO[estado]; const s = document.getElementById('eqEst'); if (s) s.textContent = TXT[estado]; }
  let sairArm = false;
  async function telaConta() {
    const n = pendentes(), f = (await fotosPend()).length; sairArm = false;
    abre(`<div class="eqtop"><div><h2>${esc(eu.nome)}</h2><p class="mut">${esc(eu.login)} · ${PERFIL[eu.perfil]}: ${PERFIL_D[eu.perfil]}</p></div><button class="x" data-e="fecha" aria-label="Fechar">×</button></div>
      <p><span id="eqEst">${esc(TXT[estado])}</span>${n || f ? `<br><b>Falta enviar: ${n} elemento${n === 1 ? '' : 's'}${f ? ` e ${f} foto${f === 1 ? '' : 's'}` : ''}</b>` : ''}</p>
      <div class="btns"><button class="btn pri" data-e="agora">Sincronizar agora</button>${eu.perfil === 'admin' ? '<button class="btn" data-e="usuarios">Usuários</button>' : ''}<button class="btn" data-e="senha">Trocar senha</button><button class="btn dan" data-e="sair">Sair</button></div>`, true);
  }
  async function telaUsuarios(aviso) {
    abre('<p>Carregando…</p>', true);
    let l; try { l = await api('GET', 'usuarios'); } catch (e) { abre(`<h2>Usuários</h2><p class="eqe">${esc(e.message)}</p><button class="btn" data-e="conta">Voltar</button>`, true); return; }
    const op = v => Object.entries(PERFIL).map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`).join('');
    abre(`<div class="eqtop"><div><h2>Usuários</h2><p class="mut">${l.filter(u => u.ativo).length} ativos</p></div><button class="x" data-e="fecha" aria-label="Fechar">×</button></div>
      ${aviso ? `<div class="eqs">Senha provisória de <b>${esc(aviso.nome)}</b> (login <b>${esc(aviso.login)}</b>):<br><code>${esc(aviso.senha)}</code><br><span class="mut">Anote agora: ela não aparece de novo. A pessoa cria a própria senha ao entrar.</span></div>` : ''}
      <h3>Novo usuário</h3><form>${campo('nome', 'Nome', 'text', 'maxlength="80" autocomplete="off"')}${campo('login', 'Login (ex.: joao.silva)', 'text', 'autocapitalize="none" autocomplete="off" spellcheck="false" maxlength="60"')}<div class="f"><label for="eq_perfil">Perfil</label><select id="eq_perfil" name="perfil">${op('tecnico')}</select></div><p class="mut">${Object.keys(PERFIL).map(k => `<b>${PERFIL[k]}</b>: ${PERFIL_D[k]}`).join('<br>')}</p><p class="eqe" role="alert"></p><button class="btn pri" type="submit">Criar usuário</button></form>
      <h3>Equipe</h3>${l.map(u => `<div class="equ ${u.ativo ? '' : 'off'}" data-id="${u.id}" data-nome="${esc(u.nome)}"><span><b>${esc(u.nome)}</b><br><span class="mut">${esc(u.login)}${u.ativo ? '' : ' · desativado'}</span></span>${u.id === eu.id ? `<span class="mut">${PERFIL[u.perfil]} (você)</span>` : `<select data-e="perfil" aria-label="Perfil de ${esc(u.nome)}">${op(u.perfil)}</select><div class="btns"><button class="btn sm" data-e="nova">Nova senha</button><button class="btn sm ${u.ativo ? 'dan' : ''}" data-e="ativo" data-v="${u.ativo ? '' : 1}">${u.ativo ? 'Desativar' : 'Reativar'}</button></div>`}</div>`).join('')}
      <div class="btns" style="margin-top:12px"><button class="btn" data-e="conta">Voltar</button></div>`, true);
    form(async d => { const u = await api('POST', 'usuarios', d); await telaUsuarios(u); tela.scrollTop = 0; });
    if (matchMedia('(pointer:coarse)').matches || aviso) document.activeElement?.blur();
  }
  async function sair(b) {
    if (!sairArm) {
      b.disabled = true; await sincronizar(); b.disabled = false; if (!tela.contains(b)) return;
      const n = pendentes() + (await fotosPend()).length; sairArm = true;
      b.textContent = n ? `Toque de novo: sair e perder ${n} alteraç${n > 1 ? 'ões' : 'ão'} sem enviar` : 'Toque de novo para sair'; b.classList.add('arm'); return;
    }
    try { await api('POST', 'sair', {}); } catch (e) { X.toast('Precisa de conexão com o servidor para sair'); return; }
    parado = true; clearTimeout(relogio); clearTimeout(sT);
    await tx(['e', 'fotos'], 'readwrite', t => { t.objectStore('e').clear(); t.objectStore('fotos').clear(); }); await X.fotosLimpar(); location.reload();
  }
  tela.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-e]'); if (!b || b.tagName === 'SELECT') { if (ev.target === tela && tela.className === 'cx') fecha(); return; }
    const u = b.closest('.equ'), e = b.dataset.e;
    if (e === 'fecha') fecha(); else if (e === 'conta') telaConta(); else if (e === 'senha') telaSenha(false); else if (e === 'usuarios') telaUsuarios(); else if (e === 'sair') sair(b);
    else if (e === 'agora') { b.disabled = true; await sincronizar(); if (tela.contains(b)) telaConta(); }
    else if (e === 'pegar') { sessionStorage.setItem('ftth-pegar', '1'); location.reload(); }
    else if (e === 'tentar') location.reload();
    else if (u && (e === 'nova' || e === 'ativo')) {
      if ((e === 'nova' || !b.dataset.v) && !b.classList.contains('arm')) { b.classList.add('arm', 'dan'); b.textContent = 'Toque de novo para confirmar'; return; }
      try { const r = await api('PATCH', 'usuarios/' + u.dataset.id, e === 'nova' ? {novaSenha: true} : {ativo: !!b.dataset.v}); await telaUsuarios(r.senha ? r : null); tela.scrollTop = 0; } catch (x) { X.toast(x.message); }
    }
  });
  tela.addEventListener('change', async ev => { const s = ev.target.closest('select[data-e=perfil]'); if (!s) return; const u = s.closest('.equ'); try { await api('PATCH', 'usuarios/' + u.dataset.id, {perfil: s.value}); X.toast(`${u.dataset.nome}: ${PERFIL[s.value]}`); } catch (x) { X.toast(x.message); telaUsuarios(); } });
  document.addEventListener('keydown', e => { if (tela.isConnected) { e.stopPropagation(); if (e.key === 'Escape' && tela.className === 'cx') fecha(); } }, true);

  /* ---------- início ---------- */
  function ligar() { pronto = true; fecha(); X.render(); }
  async function entrar() {
    if (pronto) { fecha(); return sincronizar(); }
    const r = await api('GET', `rede?desde=${desde}&epoca=${epoca}`, null, 120000); eu = null; setEu(r.eu); pronto = true; aplicar(r); await gravar(true); ligar(); X.fit(); pinta('ok'); sincronizar();
  }
  async function iniciar(ctx) {
    X = ctx; abre('<h2>Mapa FTTH Pro</h2><p class="mut">Abrindo…</p>');
    const b = document.createElement('button'); b.className = 'hb'; b.id = 'bEq'; b.innerHTML = '<i></i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg><span class="t"></span>';
    b.setAttribute('aria-label', 'Minha conta e sincronização'); b.onclick = () => estado === 'login' ? sincronizar() : telaConta(); document.querySelector('header').append(b); pinta('enviando');
    /* uma aba por vez: duas abas no mesmo aparelho gravariam uma por cima da outra */
    if (navigator.locks && !await trava()) return abre('<h2>O mapa já está aberto</h2><p>Ele está em outra aba ou janela deste aparelho.</p><button class="btn pri" data-e="pegar">Usar aqui</button>');
    addEventListener('pointerdown', () => segurando = true, true); for (const e of ['pointerup', 'pointercancel', 'blur']) addEventListener(e, v => { if (e !== 'blur' || v.target === window) setTimeout(() => segurando = false); }, true);
    for (const e of ['input', 'focusin']) document.addEventListener(e, () => ultimaEdicao = Date.now(), true);
    addEventListener('online', sincronizar); document.addEventListener('visibilitychange', () => { if (document.hidden) { const a = document.activeElement; if (a?.closest('#panel')) a.blur(); } sincronizar(); });
    try { navigator.storage?.persist?.(); } catch (e) {}
    let g, d; try { [g, d] = await Promise.all(['base', 'db'].map(k => tx('e', 'readonly', t => t.objectStore('e').get(k)))); } catch (e) { return abre('<h2>Não consegui abrir</h2><p>O navegador não deixou guardar dados neste aparelho. Saia do modo anônimo e tente de novo.</p>'); }
    if (g && d) {
      ({desde, epoca} = g); base = new Map([...g.base].map(([k, c]) => [k, canon(X.norm(JSON.parse(c)))])); d.items.forEach(X.norm); X.db = d; setEu(g.eu); ligar(); X.fit(); return sincronizar();
    }
    try { await entrar(); } catch (e) {
      if (e.cod === 401) telaLogin(); else if (e.d?.trocarSenha) telaSenha(true);
      else abre(`<h2>Sem conexão</h2><p>${esc(e.message)}. A primeira entrada neste aparelho precisa de internet.</p><button class="btn pri" data-e="tentar">Tentar de novo</button>`);
    }
  }
  function trava() {
    return new Promise(async ok => {
      const pegar = sessionStorage.getItem('ftth-pegar'); sessionStorage.removeItem('ftth-pegar');
      const pede = o => new Promise(r => navigator.locks.request('ftth-equipe', o, l => { r(!!l); return l ? new Promise(() => {}) : null; }).catch(() => { parado = true; clearTimeout(relogio); abre('<h2>O mapa foi aberto em outra aba</h2><p>Para usar aqui, toque no botão.</p><button class="btn pri" data-e="pegar">Usar aqui</button>'); }));
      if (pegar) return ok(await pede({steal: true}));
      for (let n = 0; n < 4; n++) { if (await pede({ifAvailable: true})) return ok(true); await new Promise(r => setTimeout(r, 300)); }
      ok(false);
    });
  }
  return {iniciar, salvar, sincronizar, buscarFoto, fotoGuardada, passo: () => { passoAntes = true; }, edita: () => !eu || eu.perfil !== 'consulta', perfil: () => eu?.perfil, _t: {junta, canon, diferencas}};
})();
