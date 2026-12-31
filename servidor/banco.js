// Banco de dados: tabelas, senhas e usuários
import pg from 'pg';
import {randomBytes, randomInt, scrypt, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';

const sc = promisify(scrypt);
const CUSTO = {N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024};

export const PERFIS = ['admin', 'projetista', 'tecnico'];

export function conectar(url = process.env.DATABASE_URL) {
  const b = new pg.Pool({connectionString: url, max: 10});
  b.on('error', e => console.error('banco:', e.message));
  return b;
}

export async function criarTabelas(b) {
  const c = await b.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(7201)');
    await c.query(`
      CREATE TABLE IF NOT EXISTS usuarios(
        id serial PRIMARY KEY,
        login text NOT NULL UNIQUE,
        nome text NOT NULL,
        senha text NOT NULL,
        perfil text NOT NULL,
        ativo boolean NOT NULL DEFAULT true,
        trocar_senha boolean NOT NULL DEFAULT true,
        criado timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS sessoes(
        token bytea PRIMARY KEY,
        usuario int NOT NULL REFERENCES usuarios ON DELETE CASCADE,
        visto timestamptz NOT NULL DEFAULT now());
      CREATE INDEX IF NOT EXISTS sessoes_usuario ON sessoes(usuario);
      -- cada elemento do mapa é uma linha; rev cresce a cada gravação e diz ao app o que mudou
      CREATE TABLE IF NOT EXISTS itens(
        id text PRIMARY KEY,
        ord bigserial,
        tipo text NOT NULL,
        dados jsonb NOT NULL,
        rev bigint NOT NULL,
        apagado boolean NOT NULL DEFAULT false);
      CREATE INDEX IF NOT EXISTS itens_rev ON itens(rev);
      -- epoca muda quando um backup é restaurado: os aparelhos baixam tudo de novo
      CREATE TABLE IF NOT EXISTS config(
        id int PRIMARY KEY DEFAULT 1 CHECK (id=1),
        rev bigint NOT NULL DEFAULT 0,
        epoca uuid NOT NULL DEFAULT gen_random_uuid());
      INSERT INTO config(id) VALUES (1) ON CONFLICT DO NOTHING;`);
    // três perfis; quem instalou a primeira versão tinha 'interno' (vira projetista) e 'consulta' (vira técnico, que agora só visualiza)
    await c.query(`
      ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_perfil_check;
      UPDATE usuarios SET perfil=CASE perfil WHEN 'interno' THEN 'projetista' ELSE 'tecnico' END WHERE perfil IN ('interno','consulta');
      ALTER TABLE usuarios ADD CONSTRAINT usuarios_perfil_check CHECK (perfil IN ('admin','projetista','tecnico'));`);
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}

export async function cifrar(senha) {
  const sal = randomBytes(16);
  return `s1$${sal.toString('base64')}$${(await sc(senha.normalize('NFKC'), sal, 32, CUSTO)).toString('base64')}`;
}
export async function confere(senha, guardada) {
  const [v, sal, h] = guardada.split('$');
  if (v !== 's1') return false;
  return timingSafeEqual(await sc(senha.normalize('NFKC'), Buffer.from(sal, 'base64'), 32, CUSTO), Buffer.from(h, 'base64'));
}
// sem letras e números que se confundem (0/o, 1/l)
export const senhaProvisoria = () => {
  const L = 'abcdefghjkmnpqrstuvwxyz23456789';
  const g = () => Array.from({length: 4}, () => L[randomInt(L.length)]).join('');
  return `${g()}-${g()}-${g()}`;
};
export const limparLogin = v => String(v ?? '').trim().toLowerCase();
export const loginValido = v => /^[a-z0-9][a-z0-9._@-]{1,59}$/.test(v);
