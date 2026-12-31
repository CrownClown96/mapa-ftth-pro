// Testa o servidor de verdade contra um PostgreSQL vazio:
//   TESTE_DATABASE_URL=postgres://... npm test
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {conectar, cifrar, criarTabelas} from '../banco.js';
import {criarServidor} from '../servidor.js';

const url = process.env.TESTE_DATABASE_URL; let srv, b, dir, H;
const cli = () => { let ck = ''; return async (m, r, d, h = {}) => {
  const bin = Buffer.isBuffer(d);
  const x = await fetch(H + r, {method: m, headers: {...(d ? {'content-type': bin ? 'image/jpeg' : 'application/json'} : {}), cookie: ck, ...h}, body: d ? bin ? d : JSON.stringify(d) : undefined});
  const s = x.headers.get('set-cookie'); if (s) ck = s.split(';')[0];
  return {s: x.status, j: await x.json().catch(() => null), h: x.headers};
}; };
const cto = (id, name = id, p = {}) => ({id, type: 'cto', name, lat: -22, lng: -47, obs: '', props: p});
const usuario = async (login, perfil) => { await b.query('INSERT INTO usuarios(login,nome,senha,perfil,trocar_senha) VALUES($1,$1,$2,$3,false)', [login, await cifrar('senha-boa-1'), perfil]); const c = cli(); assert.equal((await c('POST', '/api/entrar', {login, senha: 'senha-boa-1'})).s, 200); return c; };
const estado = async c => (await c('GET', '/api/rede')).j;

before(async () => {
  if (!url) throw new Error('Defina TESTE_DATABASE_URL (um banco vazio só para teste)');
  b = conectar(url); assert.equal((await b.query(`SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'`)).rows[0].n, 0, 'o banco de teste precisa estar vazio');
  dir = await mkdtemp(path.join(os.tmpdir(), 'ftth-'));
  srv = await criarServidor({banco: b, publico: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), fotos: dir, seguro: false});
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); H = 'http://127.0.0.1:' + srv.address().port;
});
after(async () => { srv?.close(); srv?.closeAllConnections(); if (b) { await b.query('DROP TABLE IF EXISTS sessoes,usuarios,itens,config'); await b.end(); } if (dir) await rm(dir, {recursive: true}); });

test('sem login não vê nada', async () => {
  const c = cli(); for (const [m, r] of [['GET', '/api/rede'], ['GET', '/api/eu'], ['GET', '/api/usuarios'], ['GET', '/api/fotos/x'], ['POST', '/api/rede'], ['PUT', '/api/fotos/x']]) assert.equal((await c(m, r)).s, 401, m + r);
});
test('usuários: provisória obriga a trocar, desativar derruba, só admin', async () => {
  const a = await usuario('chefe', 'admin'), t = await usuario('tec0', 'tecnico');
  assert.equal((await t('GET', '/api/usuarios')).s, 403);
  assert.equal((await t('POST', '/api/usuarios', {login: 'x1', nome: 'x', perfil: 'admin'})).s, 403);
  const n = (await a('POST', '/api/usuarios', {login: 'Maria.S', nome: 'Maria', perfil: 'tecnico'})).j; assert.equal(n.login, 'maria.s');
  assert.equal((await a('POST', '/api/usuarios', {login: 'maria.s', nome: 'Outra', perfil: 'tecnico'})).s, 409);
  const m = cli(); assert.equal((await m('POST', '/api/entrar', {login: 'maria.s', senha: n.senha})).j.trocarSenha, true);
  assert.equal((await m('GET', '/api/rede')).s, 403);
  assert.equal((await m('POST', '/api/senha', {atual: n.senha, nova: 'curta'})).s, 400);
  assert.equal((await m('POST', '/api/senha', {atual: n.senha, nova: 'minha-senha-9'})).s, 200);
  assert.equal((await m('GET', '/api/rede')).s, 200);
  assert.equal((await a('PATCH', '/api/usuarios/' + n.id, {ativo: false})).s, 200);
  assert.equal((await m('GET', '/api/rede')).s, 401);
  assert.equal((await m('POST', '/api/entrar', {login: 'maria.s', senha: 'minha-senha-9'})).s, 401);
  const eu = (await a('GET', '/api/eu')).j; assert.equal((await a('PATCH', '/api/usuarios/' + eu.id, {perfil: 'consulta'})).s, 400);
});
test('senha errada muitas vezes trava, mesmo tudo ao mesmo tempo', async () => {
  await usuario('alvo', 'projetista'); const c = cli();
  const r = await Promise.all(Array.from({length: 12}, () => c('POST', '/api/entrar', {login: 'alvo', senha: 'errada'})));
  assert.equal(r.filter(x => x.s === 401).length, 8); assert.equal(r.filter(x => x.s === 429).length, 4);
  assert.equal((await c('POST', '/api/entrar', {login: 'alvo', senha: 'senha-boa-1'})).s, 429);
});
test('pedido de outro site é recusado', async () => {
  const a = await usuario('orig', 'admin'); assert.equal((await a('POST', '/api/sair', {}, {origin: 'https://mal.example'})).s, 403); assert.equal((await a('GET', '/api/eu')).s, 200);
});
test('mapa: grava, só o que mudou desce, versão velha é recusada, apagado desce', async () => {
  const a = await usuario('m1', 'projetista'), c = await usuario('m2', 'projetista'); let e = await estado(a);
  const r = await a('POST', '/api/rede', {desde: e.rev, epoca: e.epoca, itens: [cto('a1'), cto('a2')], apagar: []}); assert.equal(r.s, 200);
  assert.equal((await c('POST', '/api/rede', {desde: e.rev, epoca: e.epoca, itens: [cto('a3')]})).s, 409);
  let d = (await c('GET', `/api/rede?desde=${e.rev}&epoca=${e.epoca}`)).j; assert.deepEqual(d.itens.map(i => i.id), ['a1', 'a2']); assert.equal(d.tudo, false);
  assert.equal((await c('POST', '/api/rede', {desde: d.rev, epoca: d.epoca, itens: [], apagar: ['a1']})).s, 200);
  d = (await a('GET', `/api/rede?desde=${r.j.rev}&epoca=${e.epoca}`)).j; assert.deepEqual(d.itens, [{id: 'a1', apagado: true}]);
  assert.deepEqual((await estado(a)).itens.map(i => i.id), ['a2']);
  await b.query('UPDATE config SET epoca=gen_random_uuid()'); // backup restaurado
  d = (await a('GET', `/api/rede?desde=${d.rev}&epoca=${d.epoca}`)).j; assert.equal(d.tudo, true); assert.deepEqual(d.itens.map(i => i.id), ['a2']);
});
test('20 pessoas gravando juntas: ninguém perde nada', async () => {
  const a = await usuario('j1', 'projetista');
  await Promise.all(Array.from({length: 20}, async (_, n) => { for (;;) { const e = await estado(a); const r = await a('POST', '/api/rede', {desde: e.rev, epoca: e.epoca, itens: [cto('j' + n)]}); if (r.s === 200) return; assert.equal(r.s, 409); await new Promise(o => setTimeout(o, Math.random() * 60)); } }));
  assert.equal((await estado(a)).itens.filter(i => /^j\d/.test(i.id)).length, 20);
});
test('perfis: técnico só vê; projetista edita tudo, menos usuários', async () => {
  const t = await usuario('p1', 'tecnico'), a = await usuario('p2', 'projetista'), pop = {...cto('pop9'), type: 'pop'};
  const g = async (c, itens, apagar = []) => { const e = await estado(c); return (await c('POST', '/api/rede', {desde: e.rev, epoca: e.epoca, itens, apagar})).s; };
  assert.equal(await g(a, [pop, cto('ok')]), 200); assert.equal(await g(t, [cto('v')]), 403); assert.equal(await g(t, [], ['ok']), 403);
  assert.ok((await estado(t)).itens.some(i => i.id === 'ok')); assert.equal(await g(a, [], ['pop9']), 200);
  assert.equal((await a('GET', '/api/usuarios')).s, 403); assert.equal((await t('GET', '/api/usuarios')).s, 403);
});
test('perfis da primeira versão são convertidos', async () => {
  await b.query('ALTER TABLE usuarios DROP CONSTRAINT usuarios_perfil_check'); await usuario('v1', 'interno'); await usuario('v2', 'consulta');
  await criarTabelas(b); await criarTabelas(b);
  assert.deepEqual((await b.query(`SELECT perfil FROM usuarios WHERE login IN ('v1','v2') ORDER BY login`)).rows.map(r => r.perfil), ['projetista', 'tecnico']);
});
test('dados inválidos não entram', async () => {
  const a = await usuario('i1', 'projetista'), e = await estado(a);
  for (const i of [{...cto('x'), type: 'nada'}, {...cto('<b>')}, {...cto('x'), lat: 'a'}, {id: 'c', type: 'cabo', name: 'c', props: {}, coords: [[1, 2]]}, null]) assert.equal((await a('POST', '/api/rede', {desde: e.rev, epoca: e.epoca, itens: [i]})).s, 422);
  assert.equal((await estado(a)).rev, e.rev);
});
test('fotos: só imagem, só com login, nome seguro', async () => {
  const a = await usuario('f1', 'projetista'), t = await usuario('f2', 'tecnico'), jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50)]);
  assert.equal((await t('PUT', '/api/fotos/abc1', jpg)).s, 403); assert.equal((await a('PUT', '/api/fotos/abc1', jpg)).s, 201); assert.equal((await t('GET', '/api/fotos/abc1')).s, 200); assert.equal((await a('PUT', '/api/fotos/abc2', Buffer.from('<script>'))).s, 415);
  assert.equal((await a('PUT', '/api/fotos/..%2f..%2fx', jpg)).s, 404); assert.equal((await a('GET', '/api/fotos/abc1')).h.get('content-type'), 'image/jpeg');
  assert.equal((await a('PUT', '/api/fotos/abc3', Buffer.concat([jpg, Buffer.alloc(11e6)])).catch(() => ({s: 413}))).s, 413);
});
test('app sai marcado como do servidor e com proteção de código', async () => {
  const r = await fetch(H + '/'), t = await r.text(); assert.match(t, /data-servidor="1"/); assert.match(r.headers.get('content-security-policy'), /sha256-/);
  for (const p of ['/.git/config', '/servidor/.env', '/%2e%2e/etc/passwd', '/nada.js']) assert.equal((await fetch(H + p)).status, 404, p);
});
