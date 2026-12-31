// Cria um administrador, ou dá uma senha nova a um usuário que já existe:
//   docker compose exec app node criar-admin.js <login> "<nome>"
import {conectar, criarTabelas, cifrar, senhaProvisoria, limparLogin, loginValido} from './banco.js';
const login = limparLogin(process.argv[2]), nome = (process.argv[3] || login).trim().slice(0, 80);
if (!loginValido(login)) {
  console.error('Login inválido. Use letras sem acento, números, ponto ou traço. Ex.: node criar-admin.js joao.silva "João Silva"');
  process.exit(1);
}
const b = conectar();
await criarTabelas(b);
const senha = senhaProvisoria();
const r = await b.query(`INSERT INTO usuarios(login,nome,senha,perfil) VALUES($1,$2,$3,'admin')
  ON CONFLICT(login) DO UPDATE SET senha=$3, perfil='admin', ativo=true, trocar_senha=true RETURNING id`, [login, nome, await cifrar(senha)]);
await b.query('DELETE FROM sessoes WHERE usuario=$1', [r.rows[0].id]);
console.log(`\n  Login: ${login}\n  Senha provisória: ${senha}\n  (o sistema pede uma senha nova na primeira entrada)\n`);
await b.end();
