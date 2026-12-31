# XWSG Galaxy Forge 3.6.14

Editor independente de mapas galácticos para XWSG, feito em HTML e JavaScript. A versão publicada funciona no navegador e não exige servidor, instalação, internet ou API para editar e gerar mapas.

## Recursos principais

- Biblioteca de cenários e presets, incluindo mapas originais, mapas randomizados, campanhas Legends e topologias inspiradas em Rebellion, WAR, Empire at War e X-Wing.
- Mapa vazio como primeira opção para construção manual.
- Edição de planetas, Homeworlds, nós de trânsito, rotas e setores territoriais; setores podem ser movidos, renomeados e recoloridos, com posição e metadados preservados no JSON. Ferramentas de grupo, desfazer/refazer, zoom, medição e exportação PNG.
- Gerador procedural com 8–120 planetas, setores, diferentes topologias, sementes reproduzíveis, facções, Homeworlds, custos, rotas e elementos de trânsito.
- Wormholes ocultáveis visualmente sem remoção do mapa/JSON; randomização substitutiva e adição incremental de novas conexões.
- Variantes sucessivas tentam evitar repetir os pares de wormholes da geração anterior; histórico local separado por preset e configuração.
- Importação/exportação JSON no formato `xwsg-map-v1`, salvamento local no navegador e galeria de cenários.

## Setores territoriais

Clique em ✎ Editar setores para abrir o painel de edição. No mapa, clique no nome de um setor para selecioná-lo e arraste o próprio nome para reposicionar o centro da área territorial; também é possível arrastar o marcador central. Mover um planeta agora altera somente a posição daquele planeta: os centros, rótulos e limites visuais dos setores não acompanham o planeta, e sua atribuição territorial permanece estável. Para redistribuir territórios, mova explicitamente o setor ou edite suas coordenadas. É possível alterar o nome e a cor ou informar coordenadas X/Y. As alterações podem ser desfeitas/refeitas e são preservadas nos campos `sectors` e `sectorId` do JSON, inclusive após importar e exportar novamente.

## Wormholes

**Revelar wormholes** alterna apenas a visualização no editor. Rotas ocultas continuam no mapa, nos cálculos e no JSON exportado. **Randomizar wormholes** substitui os pares atuais. **Adicionar wormholes aleatórios** acrescenta novos pares sem apagar as conexões existentes, evita pares já conectados por qualquer rota e exclui Homeworlds. A descoberta individual e a visibilidade durante a partida são responsabilidade do motor XWSG, não do editor de layout.

## Gerar mapas

Use **Gerar rápido** para modelos predefinidos ou **Configurar geração** para escolher catálogo, quantidade de planetas, setores, jogadores/Homeworlds, topologia, espaçamento, highways, densidade, flancos, custos, redundância, wormholes e elementos de trânsito. A mesma configuração e semente reproduzem a geração. Os nomes podem vir de catálogos Star Wars; coordenadas e ligações geradas são construções de cenário, não uma afirmação de geografia canônica exata.

## Validação da versão 3.5

A bateria atual registra **50/50 testes aprovados**, com 4 casos de rejeição esperada quando a quantidade de wormholes não pode ser distribuída sem usar Homeworlds. Foram verificados contagem de planetas, IDs, extremidades e duplicidade de rotas, auto-conexões, custos, conectividade convencional, quantidade de Homeworlds, wormholes e validação de pedidos impossíveis. Resultados detalhados em `test-results.json`.

A validação foi executada diretamente sobre a função procedural embutida no HTML, em testes automatizados de lógica. Não equivale a um teste manual completo em navegadores/dispositivos.

## Limitações

O Galaxy Forge é um editor e gerador de mapas, não executa partidas, combate, economia, produção, logística ou descoberta de wormholes por jogador. Efeitos de terreno e regras estratégicas precisam ser implementados no motor de campanha. O JSON descreve o layout e seus metadados.
