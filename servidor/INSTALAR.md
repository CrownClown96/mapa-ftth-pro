# Instalar o Mapa FTTH Pro no servidor da empresa

## 1. Antes de começar
- **VM**: Ubuntu Server 26.04 LTS, 4 núcleos, 8 GB de memória, 100 GB ou mais em SSD.
- **Endereço (domínio)**: crie um registro DNS tipo **A**, por exemplo `mapa.suaempresa.com.br`, apontando para o IP público da VM. Pode ser um subdomínio do site que a empresa já tem, sem custo. Sem isso não há HTTPS, e sem HTTPS o celular não libera o GPS nem a instalação do app.
- **Firewall**: libere para a internet só as portas **80** e **443**. Deixe o SSH (22) só para a rede interna ou VPN. O banco de dados não fica exposto.

### Ainda sem domínio?
Dá para instalar só com o IP público: quando o instalador perguntar o endereço, digite o IP. A conexão já fica criptografada. Se o navegador mostrar um aviso de certificado, o certificado para IP não saiu: confira se as portas 80 e 443 chegam na VM. Com o aviso, o app não instala no celular nem abre sem internet.

Quando tiver o domínio apontando para a VM:

```bash
cd /opt/mapa-ftth-pro/servidor
sudo ./instalar.sh mapa.suaempresa.com.br
```

Mapa, fotos, usuários e senhas continuam. Como o endereço muda, **antes de trocar** peça para todos abrirem o app com internet e esperarem a bolinha verde: o que não foi enviado fica preso no endereço antigo. Depois cada um entra de novo pelo endereço novo.

## 2. Instalar
Na VM:

```bash
sudo apt update && sudo apt install -y git
sudo git clone https://github.com/CrownClown96/mapa-ftth-pro.git /opt/mapa-ftth-pro
cd /opt/mapa-ftth-pro/servidor
sudo ./instalar.sh
```

O instalador pergunta o endereço, seu nome e seu login, e mostra uma **senha provisória**. Abra o endereço no navegador, entre e crie sua senha.

## 3. Trazer a rede que já existe
1. No aparelho que tem o mapa completo, abra o app **antigo**: Rede → Dados → **Backup (.json)**. As fotos vão junto.
2. No endereço **novo**, entre como administrador: Rede → Dados → **Importar arquivo** e escolha o backup.
3. Confira no mapa. Só depois disso pare de usar o app antigo.

Se mais de um aparelho tem dados diferentes, importe um por vez e confira: o que veio do mesmo backup não duplica, mas uma mesma caixa cadastrada em dois aparelhos aparece duas vezes.

## 4. Criar a equipe
Toque no botão da pessoa, no alto à direita → **Usuários**.

| Perfil | Pode |
|---|---|
| Administrador | tudo no mapa, e cuida dos usuários |
| Projetista | editar todo o mapa e importar arquivos |
| Técnico de campo | só visualizar, e baixar o PDF do diagrama de fusão |

A bolinha ao lado da pessoa mostra a situação: verde, tudo enviado; amarela, enviando ou esperando você terminar uma edição; laranja, sem conexão (o que mudar fica guardado e vai depois); vermelha, precisa de atenção.

Se a empresa usa a chave do Google para o satélite, inclua o endereço novo na lista de sites permitidos da chave.

## 5. Backup
Todo dia às 2h o sistema grava em `/opt/mapa-ftth-pro/servidor/backups` o banco (últimos 14 dias) e as fotos. **Copie essa pasta para outra máquina**: se o disco da VM quebrar, o backup que está nela vai junto.

```bash
cd /opt/mapa-ftth-pro/servidor
sudo docker compose exec backup sh /backup.sh agora     # backup na hora
sudo ls backups                                         # ver os backups
sudo ./restaurar.sh backups/banco-AAAA-MM-DD_HHMMSS.dump  # voltar para um deles
```

## 6. Atualizar pelo PowerShell
A versão nova vem num arquivo só, `mapa-ftth.tar.gz`. No computador, com o arquivo em Downloads (troque `usuario` pelo usuário da VM):

```powershell
cd $HOME\Downloads
scp mapa-ftth.tar.gz usuario@138.59.192.202:/tmp/
ssh -t usuario@138.59.192.202 "sudo tar xzf /tmp/mapa-ftth.tar.gz -C /opt && sudo /opt/mapa-ftth-pro/servidor/atualizar.sh"
```

O mapa, os usuários, as fotos e os backups ficam fora do pacote e continuam como estão. Se a VM não aceitar a conexão, instale o SSH nela (`apt install -y openssh-server`) e libere a porta 22 só para o seu computador, a rede interna ou a VPN.

## 7. Dia a dia
```bash
sudo docker compose ps                                         # ver se está tudo no ar
sudo docker compose logs --tail 50 app web                     # ver erros
sudo docker compose exec app node criar-admin.js joao.silva    # administrador perdeu a senha
```

O sistema volta sozinho quando a VM reinicia. Se o site não abrir com HTTPS, confira se o DNS aponta para o IP certo e se as portas 80 e 443 chegam na VM, e veja `sudo docker compose logs web`.
