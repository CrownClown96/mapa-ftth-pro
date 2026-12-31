// Mapa FTTH Pro - servidor: entrega o app, login, mapa compartilhado e fotos
import http from 'node:http';
import {readFile, writeFile, rename, mkdir, stat, access, unlink} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash, randomBytes} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {conectar, criarTabelas, cifrar, confere, senhaProvisoria, limparLogin, loginValido, PERFIS} from './banco.js';

const DIAS_SESSAO = 90, MB = 1024 * 1024;
const TIPOS = new Set(['pop', 'reserva', 'poste', 'ceo', 'cto', 'derivacao', 'cliente', 'cabo', 'drop', 'semposte']);
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json'};
const ID = /^[^\u0000-\u001f<>"'&\\/]{1,80}$/, FOTO = /^[A-Za-z0-9_-]{1,60}$/;

class Erro extends Error { constructor(cod, msg, extra) { super(msg); this.cod = cod; this.extra = extra; } }
const hash = t => createHash('sha256').update(t).digest();

function corpo(req, max) {
  return new Promise((ok, ko) => {
    let n = 0, cheio = false; const p = [];
    req.on('data', d => { n += d.length; if (n > max) { if (!cheio) { cheio = true; p.length = 0; ko(new Erro(413, 'Arquivo grande demais')); } } else p.push(d); });
    req.on('end', () => ok(Buffer.concat(p))); req.on('error', ko);
  });
}
async function json(req, max = 10240) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw new Erro(415, 'Formato inválido');
  let j; try { j = JSON.parse((await corpo(req, max)).toString('utf8')); } catch (e) { if (e instanceof Erro) throw e; throw new Erro(400, 'Dados inválidos'); }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Erro(400, 'Dados inválidos');
  return j;
}
const texto = (v, max, nome) => { const s = typeof v === 'string' ? v.trim() : ''; if (!s || s.length > max) throw new Erro(400, `${nome}: preencha com até ${max} letras`); return s; };
function senhaNova(v) { if (typeof v !== 'string' || v.length < 8 || v.length > 200) throw new Erro(400, 'A senha precisa ter pelo menos 8 caracteres'); return v; }
const pub = u => ({id: u.id, login: u.login, nome: u.nome, perfil: u.perfil, ativo: u.ativo, trocarSenha: u.trocar_senha});
const tipoFoto = b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
  : b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'image/png'
  : b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp' : null;

export async function criarServidor({banco, publico, fotos, seguro = true}) {
  await criarTabelas(banco);
  await mkdir(fotos, {recursive: true});
  const COOKIE = seguro ? '__Host-ftth' : 'ftth';

  /* ---------- app (arquivos) ---------- */
  // o app sabe que está no servidor por este atributo; no GitHub Pages ele continua como antes
  const pagina = (await readFile(path.join(publico, 'index.html'), 'utf8')).replace('<html lang="pt-BR">', '<html lang="pt-BR" data-servidor="1">');
  if (!pagina.includes('data-servidor="1"')) throw new Error('index.html fora do formato esperado');
  // só roda o código do próprio app: texto cadastrado no mapa nunca vira código
  const scripts = [...pagina.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${hash(m[1]).toString('base64')}'`).join(' ');
  const CSP = `default-src 'self'; script-src 'self' ${scripts}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' https:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;

  async function arquivo(req, res, url) {
    let p; try { p = decodeURIComponent(url.pathname); } catch { throw new Erro(400, 'Endereço inválido'); }
    if (p === '/' || p === '/index.html') {
      res.writeHead(200, {'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache'});
      return res.end(req.method === 'HEAD' ? undefined : pagina);
    }
    const f = path.join(publico, p), mime = MIME[path.extname(f)];
    if (!mime || p.includes('\0') || !f.startsWith(publico + path.sep) || p.split('/').some(x => x.startsWith('.'))) throw new Erro(404, 'Não encontrado');
    const s = await stat(f).catch(() => null);
    if (!s?.isFile()) throw new Erro(404, 'Não encontrado');
    const etag = `"${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}"`;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, {ETag: etag}); return res.end(); }
    res.writeHead(200, {'Content-Type': mime, 'Content-Length': s.size, 'Cache-Control': 'no-cache', ETag: etag});
    if (req.method === 'HEAD') return res.end();
    createReadStream(f).on('error', () => res.destroy()).pipe(res);
  }

  /* ---------- sessão ---------- */
  const cookie = (v, seg) => `${COOKIE}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seg}${seguro ? '; Secure' : ''}`;
  const token = req => (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1) || '';
  async function quem(req, res) {
    const t = token(req); if (!t) throw new Erro(401, 'Entre com seu login');
    const r = await banco.query(`SELECT u.*, s.visto < now() - interval '1 day' AS renovar FROM sessoes s JOIN usuarios u ON u.id=s.usuario
      WHERE s.token=$1 AND u.ativo AND s.visto > now() - make_interval(days => $2)`, [hash(t), DIAS_SESSAO]);
    const u = r.rows[0]; if (!u) throw new Erro(401, 'Entre com seu login');
    if (u.renovar) { await banco.query('UPDATE sessoes SET visto=now() WHERE token=$1', [hash(t)]); res.setHeader('Set-Cookie', cookie(t, DIAS_SESSAO * 86400)); }
    return u;
  }
  async function abrirSessao(res, id) {
    const t = randomBytes(32).toString('base64url');
    await banco.query('INSERT INTO sessoes(token,usuario) VALUES($1,$2)', [hash(t), id]);
    res.setHeader('Set-Cookie', cookie(t, DIAS_SESSAO * 86400));
  }
  // tentativas de senha: 8 por login e 60 por endereço a cada 15 min
  const falhas = new Map();
  const cont = k => { const f = falhas.get(k); return f && f.ate > Date.now() ? f.n : 0; };
  const soma = k => { const n = cont(k) + 1; falhas.set(k, {n, ate: n === 1 ? Date.now() + 9e5 : falhas.get(k).ate}); return n; };
  const limpeza = setInterval(() => {
    for (const [k, f] of falhas) if (f.ate < Date.now()) falhas.delete(k);
    banco.query(`DELETE FROM sessoes WHERE visto < now() - make_interval(days => $1)`, [DIAS_SESSAO]).catch(() => {});
  }, 36e5); limpeza.unref();
  // o Caddy põe o endereço de quem acessa no fim do X-Forwarded-For
  const origem = req => (req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress;
  const FALSA = await cifrar(randomBytes(12).toString('hex'));

  /* ---------- mapa ---------- */
  const TRAVA = 7202;
  async function puxar(q, desde, epoca) {
    // uma consulta só: a posição (rev) e os itens são do mesmo instante
    const r = await q.query(`SELECT c.rev, c.epoca, (SELECT coalesce(json_agg(CASE WHEN i.apagado THEN json_build_object('id',i.id,'apagado',true) ELSE i.dados::json END ORDER BY i.ord),'[]')
      FROM itens i WHERE (CASE WHEN c.epoca::text=$2 AND $1::bigint<=c.rev THEN i.rev>$1::bigint ELSE NOT i.apagado END)) AS itens,
      NOT (c.epoca::text=$2 AND $1::bigint<=c.rev) AS tudo FROM config c`, [desde, epoca]);
    const l = r.rows[0]; return {rev: +l.rev, epoca: l.epoca, tudo: l.tudo, itens: l.itens};
  }
  function validarItem(i) {
    const n = v => typeof v === 'number' && isFinite(v);
    if (!i || typeof i !== 'object' || typeof i.id !== 'string' || !ID.test(i.id) || !TIPOS.has(i.type) || typeof i.name !== 'string' || i.name.length > 200
      || !i.props || typeof i.props !== 'object' || Array.isArray(i.props)) throw new Erro(422, 'Elemento inválido', {id: i?.id});
    const linha = ['cabo', 'drop', 'semposte'].includes(i.type);
    if (linha ? !(Array.isArray(i.coords) && i.coords.length >= 2 && i.coords.every(c => Array.isArray(c) && c.length === 2 && c.every(n))) : !(n(i.lat) && n(i.lng)))
      throw new Erro(422, `${i.name}: posição inválida`, {id: i.id});
  }
  async function enviar(u, j) {
    if (u.perfil === 'consulta') throw new Erro(403, 'Seu perfil é só de consulta');
    const itens = j.itens ?? [], apagar = j.apagar ?? [];
    if (!Array.isArray(itens) || !Array.isArray(apagar) || !Number.isSafeInteger(j.desde) || apagar.some(x => typeof x !== 'string')) throw new Erro(400, 'Dados inválidos');
    itens.forEach(validarItem);
    if (new Set(itens.map(i => i.id)).size !== itens.length) throw new Erro(400, 'Dados repetidos');
    const c = await banco.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT pg_advisory_xact_lock($1)', [TRAVA]);
      const cfg = (await c.query('SELECT rev, epoca FROM config')).rows[0];
      // só grava quem já está com o mapa mais novo; senão o app baixa, junta e tenta de novo
      if (cfg.epoca !== j.epoca || +cfg.rev !== j.desde) throw new Erro(409, 'O mapa mudou');
      if (u.perfil === 'tecnico') {
        const ids = [...itens.map(i => i.id), ...apagar];
        const r = await c.query(`SELECT 1 FROM itens WHERE id=ANY($1) AND tipo='pop' LIMIT 1`, [ids]);
        if (r.rowCount || itens.some(i => i.type === 'pop')) throw new Erro(403, 'Só administrador ou interno altera o POP');
      }
      if (!itens.length && !apagar.length) { await c.query('COMMIT'); return {rev: +cfg.rev}; }
      const rev = +cfg.rev + 1;
      if (itens.length) await c.query(`INSERT INTO itens(id,tipo,dados,rev)
        SELECT e.v->>'id', e.v->>'type', e.v, $2 FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY e(v,n) ORDER BY e.n
        ON CONFLICT(id) DO UPDATE SET tipo=excluded.tipo, dados=excluded.dados, rev=excluded.rev, apagado=false`, [JSON.stringify(itens), rev]);
      if (apagar.length) await c.query('UPDATE itens SET apagado=true, rev=$2 WHERE id=ANY($1) AND NOT apagado', [apagar, rev]);
      await c.query('UPDATE config SET rev=$1', [rev]);
      await c.query('COMMIT');
      return {rev};
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  }

  /* ---------- rotas ---------- */
  async function api(req, res, url) {
    const rota = req.method + ' ' + url.pathname.replace(/^\/api/, '');
    const ok = (o, cod = 200) => { res.writeHead(cod, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'}); res.end(JSON.stringify(o)); };
    if (rota === 'GET /saude') { await banco.query('SELECT 1'); return ok({ok: true}); }
    if (req.method !== 'GET') { // pedido vindo de outro site: recusa
      const o = req.headers.origin; let h = null; try { h = o && new URL(o).host; } catch {}
      if (o && h !== req.headers.host) throw new Erro(403, 'Origem não permitida');
    }
    if (rota === 'POST /entrar') {
      const j = await json(req), login = limparLogin(j.login), ip = origem(req), kl = 'l' + login + '|' + ip, ki = 'i' + ip;
      if (cont(kl) >= 8 || cont(ki) >= 60) throw new Erro(429, 'Muitas tentativas. Espere 15 minutos e tente de novo.');
      soma(kl); soma(ki); // conta antes de conferir: tentativas ao mesmo tempo não escapam
      const u = (await banco.query('SELECT * FROM usuarios WHERE login=$1', [login])).rows[0];
      const certa = await confere(String(j.senha ?? '').slice(0, 200), u?.senha || FALSA);
      if (!u || !certa || !u.ativo) throw new Erro(401, 'Login ou senha incorretos');
      falhas.delete(kl); const f = falhas.get(ki); if (f) f.n--;
      await abrirSessao(res, u.id); return ok(pub(u));
    }
    if (rota === 'POST /sair') { await banco.query('DELETE FROM sessoes WHERE token=$1', [hash(token(req))]); res.setHeader('Set-Cookie', cookie('', 0)); return ok({}); }

    const u = await quem(req, res);
    if (rota === 'GET /eu') return ok(pub(u));
    if (rota === 'POST /senha') {
      const j = await json(req), k = 's' + u.id;
      if (cont(k) >= 8) throw new Erro(429, 'Muitas tentativas. Espere 15 minutos.');
      if (!await confere(String(j.atual ?? '').slice(0, 200), u.senha)) { soma(k); throw new Erro(400, 'A senha atual não confere'); }
      if (senhaNova(j.nova) === j.atual) throw new Erro(400, 'Escolha uma senha diferente da atual');
      await banco.query('UPDATE usuarios SET senha=$2, trocar_senha=false WHERE id=$1', [u.id, await cifrar(j.nova)]);
      await banco.query('DELETE FROM sessoes WHERE usuario=$1', [u.id]); // sai dos outros aparelhos
      await abrirSessao(res, u.id); return ok(pub({...u, trocar_senha: false}));
    }
    if (u.trocar_senha) throw new Erro(403, 'Troque a senha provisória para continuar', {trocarSenha: true});

    if (rota === 'GET /rede') {
      const d = Number(url.searchParams.get('desde') || 0);
      return ok({eu: pub(u), ...await puxar(banco, Number.isSafeInteger(d) && d >= 0 ? d : 0, url.searchParams.get('epoca') || '')});
    }
    if (rota === 'POST /rede') return ok(await enviar(u, await json(req, 40 * MB)));

    const mf = /^\/api\/fotos\/([^/]+)$/.exec(url.pathname);
    if (mf) {
      if (!FOTO.test(mf[1])) throw new Erro(404, 'Foto não encontrada');
      const f = path.join(fotos, mf[1]);
      if (req.method === 'GET') {
        const b = await readFile(f).catch(() => null); if (!b) throw new Erro(404, 'Foto não encontrada');
        res.writeHead(200, {'Content-Type': tipoFoto(b) || 'application/octet-stream', 'Content-Length': b.length, 'Cache-Control': 'private, no-store'}); return res.end(b);
      }
      if (req.method === 'PUT') {
        if (u.perfil === 'consulta') throw new Erro(403, 'Seu perfil é só de consulta');
        const b = await corpo(req, 10 * MB); if (!tipoFoto(b)) throw new Erro(415, 'Isto não é uma foto');
        if (await access(f).then(() => true, () => false)) return ok({}); // foto não muda: a primeira vale
        const tmp = path.join(fotos, '.' + randomBytes(8).toString('hex'));
        try { await writeFile(tmp, b); await rename(tmp, f); } catch (e) { await unlink(tmp).catch(() => {}); throw e; }
        return ok({}, 201);
      }
    }
    if (url.pathname.startsWith('/api/usuarios')) {
      if (u.perfil !== 'admin') throw new Erro(403, 'Só o administrador cuida dos usuários');
      if (rota === 'GET /usuarios') return ok((await banco.query('SELECT * FROM usuarios ORDER BY ativo DESC, lower(nome)')).rows.map(pub));
      if (rota === 'POST /usuarios') {
        const j = await json(req), login = limparLogin(j.login), nome = texto(j.nome, 80, 'Nome');
        if (!loginValido(login)) throw new Erro(400, 'Login: use letras sem acento, números, ponto ou traço');
        if (!PERFIS.includes(j.perfil)) throw new Erro(400, 'Escolha o perfil');
        const senha = senhaProvisoria();
        const r = await banco.query('INSERT INTO usuarios(login,nome,senha,perfil) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING *', [login, nome, await cifrar(senha), j.perfil]);
        if (!r.rowCount) throw new Erro(409, 'Já existe um usuário com esse login');
        return ok({...pub(r.rows[0]), senha}, 201);
      }
      const mu = /^PATCH \/usuarios\/(\d{1,9})$/.exec(rota);
      if (mu) {
        const j = await json(req), id = +mu[1], novo = {};
        if (id === u.id && (('ativo' in j && j.ativo !== true) || ('perfil' in j && j.perfil !== 'admin') || j.novaSenha)) throw new Erro(400, 'Para não perder o acesso, peça a outro administrador para mudar o seu usuário');
        if ('nome' in j) novo.nome = texto(j.nome, 80, 'Nome');
        if ('perfil' in j) { if (!PERFIS.includes(j.perfil)) throw new Erro(400, 'Perfil inválido'); novo.perfil = j.perfil; }
        if ('ativo' in j) { if (typeof j.ativo !== 'boolean') throw new Erro(400, 'Dados inválidos'); novo.ativo = j.ativo; }
        let senha; if (j.novaSenha) { senha = senhaProvisoria(); novo.senha = await cifrar(senha); novo.trocar_senha = true; }
        const k = Object.keys(novo); if (!k.length) throw new Erro(400, 'Nada para mudar');
        const r = await banco.query(`UPDATE usuarios SET ${k.map((x, n) => `${x}=$${n + 2}`).join(',')} WHERE id=$1 RETURNING *`, [id, ...k.map(x => novo[x])]);
        if (!r.rowCount) throw new Erro(404, 'Usuário não encontrado');
        if (senha || novo.ativo === false) await banco.query('DELETE FROM sessoes WHERE usuario=$1', [id]);
        return ok({...pub(r.rows[0]), senha});
      }
    }
    throw new Erro(404, 'Não encontrado');
  }

  const srv = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin'); res.setHeader('Content-Security-Policy', CSP);
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else if (req.method === 'GET' || req.method === 'HEAD') await arquivo(req, res, url);
      else throw new Erro(405, 'Não permitido');
    } catch (e) {
      const conhecido = e instanceof Erro; if (!conhecido) console.error(new Date().toISOString(), req.method, req.url.split('?')[0], e);
      if (res.headersSent) return res.destroy();
      const cod = conhecido ? e.cod : 500;
      if (cod === 413) res.setHeader('Connection', 'close');
      res.writeHead(cod, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
      res.end(JSON.stringify({erro: conhecido ? e.message : 'Erro no servidor', ...(e.extra || {})}));
    }
  });
  srv.on('close', () => clearInterval(limpeza));
  return srv;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const banco = conectar(), aqui = path.dirname(fileURLToPath(import.meta.url));
  let srv;
  for (let n = 1; !srv; n++) try {
    srv = await criarServidor({banco, publico: path.resolve(process.env.PUBLICO || path.join(aqui, '..')), fotos: path.resolve(process.env.FOTOS || '/dados/fotos'), seguro: process.env.SEM_HTTPS !== '1'});
  } catch (e) { if (n >= 15 || !['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', '57P03'].includes(e.code)) throw e; await new Promise(r => setTimeout(r, 2000)); }
  const porta = +process.env.PORTA || 3000;
  srv.listen(porta, () => console.log('Mapa FTTH Pro no ar, porta', porta));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { srv.close(() => banco.end().then(() => process.exit(0))); srv.closeIdleConnections(); setTimeout(() => process.exit(0), 5000).unref(); });
}
