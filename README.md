# Mapa FTTH Pro: versão 1

App web (PWA) para mapear redes FTTH. Funciona no navegador do celular e do computador e pode ser "instalado" na tela inicial.

## O que já faz
- Mapa de ruas e satélite, com escala e GPS (posição ao vivo e "colocar aqui pelo GPS").
- Cadastro no mapa: POP/OLT, CEO, CTO, derivação, cliente (pontos) e cabo e drop (linhas desenhadas tocando no traçado).
- Cabos e drops "grudam" nas caixas quando você toca nelas; mover uma caixa arrasta a ponta dos cabos junto.
- Cabo: nº de fibras (1 a 144), uso (tronco, distribuição, atendimento), lançamento, reserva técnica, comprimento calculado.
- CEO e CTO: splitters (1:2 a 1:64, com perda típica em dB) e fusões fibra a fibra, com cores no padrão ABNT (1 Verde, 2 Amarelo, 3 Branco, 4 Azul…; acima de 12 fibras mostra o tubo).
- CTO: portas (4/8/16/24) com ocupação por cliente; ao desenhar um drop da CTO ao cliente a primeira porta livre é ligada sozinha.
- Resumo da rede (CTOs, CEOs, clientes, km de cabo, ocupação de portas), busca e lista.
- Desfazer, exportar backup (.json), Google Earth (.kml) e GeoJSON; importar .json, .geojson e .kml.
- Funciona sem sinal depois do primeiro acesso (app e trechos de mapa já vistos).

## Dois jeitos de usar
- **Servidor da empresa** (pasta `servidor/`): login, perfis e mapa compartilhado com a equipe. Instalação em [servidor/INSTALAR.md](servidor/INSTALAR.md).
- **Só os arquivos** (GitHub Pages ou outra hospedagem estática): sem login, dados salvos só no aparelho.

## Suposições desta versão (confirmar)
1. Sem o servidor, os dados ficam salvos **no próprio aparelho**.
2. Splitters e fusões ficam **dentro** de CEOs e CTOs (não são pontos soltos no mapa).
3. Derivação é um ponto no cabo (sangria) sem detalhes internos.
4. A rede de exemplo (Campinas/SP) é só para demonstração: botão "Começar do zero".

## Como rodar
Precisa ser servido por HTTPS (para GPS e instalação). Qualquer hospedagem estática serve (GitHub Pages, Netlify, servidor da empresa). Para testar no computador: `python3 -m http.server` nesta pasta e abrir http://localhost:8000.
