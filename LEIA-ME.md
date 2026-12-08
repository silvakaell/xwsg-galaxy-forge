# XWSG Galaxy Forge 2.0

Aplicativo independente, em HTML/JavaScript, com biblioteca e geração procedural. Abra `XWSG_Galaxy_Forge_2.0.html` no Chrome, Edge ou Firefox. Não requer servidor, instalação, internet ou API. Caso o navegador do chat não execute HTML, salve o arquivo e abra-o em seu navegador. O teste automatizado foi feito no Chromium carregando o conteúdo HTML local (o ambiente de teste bloqueia navegação `file://`).

## Biblioteca
27 mapas: 3 originais, 12 randomizados (28/48/70 planetas), 4 campanhas Legends de 120 planetas, 4 playtests radiais e 4 playtests lineares. Os mapas de biblioteca foram incorporados a partir dos JSONs anteriores; não foram regenerados nem rebalanceados. O editor abre por padrão o Linear Beta. A galeria permite comparar e abrir qualquer cenário.

## Gerar mapas
1. Clique em **Criar mapa aleatório**.
2. Escolha um modelo rápido ou ajuste as opções. O catálogo ampliado contém 183 nomes de mundos/locais de Star Wars, incluindo alguns sistemas e luas; o original contém os 27 planetas do playtest anterior. A Death Star é uma estação opcional, não um planeta.
3. Escolha 8–120 planetas, 2–12 setores (mínimo dois planetas por setor), uma das sete topologias ou escolha aleatória. Ajuste o espaçamento, as highways (a topologia paralela exige duas), os custos, densidade, flancos e redundância. Densidade local controla ligações extras, não é uma porcentagem de todas as ligações possíveis. Pesos dos setores distribuem o total definido. Configure a contagem de pontos de trânsito, asteroides, nebulosas, estações e wormholes. O total máximo é 300 nós, além do limite de 1500 rotas no importador.
4. Escolha 0–8 jogadores, quantidade inicial de planetas por jogador, capitais, nomes das facções, distribuição inicial e colônias neutras. Os territórios são atribuídos por proximidade ponderada às capitais com rodízio; igualdade de contagem não garante conectividade territorial ou equilíbrio militar/econômico.
5. **Gerar e abrir no editor**. Use **Nova semente** para outra variante. A mesma configuração e semente reproduzem a mesma saída. Para recuperar uma configuração exportada, importe o JSON e use **Usar configuração do mapa atual**. A geração utiliza nomes de Star Wars, mas as coordenadas e ligações novas são fictícias; as quatro campanhas Legends mantêm a geografia aproximada anterior.

## Editar e exportar
Arraste nós, selecione uma rota para editar seu custo/tipo/nome, use Conectar nós ou + Wormhole para adicionar ligações, calcule percursos e simule bloqueios. Cruzamentos de linhas não são conexões. Use Exportar JSON para guardar o mapa e Importar JSON para recuperá-lo. Salvar localmente mantém um único mapa no armazenamento do navegador, quando disponível. Guarde os JSONs para preservar vários mapas. A biblioteca interna permanece intacta.

## Integração
O formato é `xwsg-map-v1` (nodes/routes), com `generation` (opções e semente), `starts` (capitais), `homeworld` e `neutral_colony` opcionais. O backend deve interpretar esses campos, bem como custos, bloqueios, terreno e wormholes. O editor não executa combate, produção, logística ou efeitos de terreno. As highways são marcadas por `lane`; o custo configurado vale por trecho, inclusive nos pontos de trânsito, com mínimo de um turno por trecho. Os custos de rotas arriscadas divididas podem aumentar em relação à rota original. Colônias neutras são metadados, sem guarnições. Não há geração de frotas. A configuração registrada permite regenerar o mapa original, não reproduzir edições manuais posteriores (use o JSON para isso). O mapa procedural tem conectividade convencional garantida, e a opção de redundância evita desconexão pela remoção de um único nó. Balanceamento em partidas reais ainda necessário.

## Validação
27 cenários de biblioteca carregados; galeria com 27 cartões; 24 combinações de topologia/semente com reprodução idêntica, contagem, conectividade sem wormholes, ausência de duplicatas e territórios iniciais verificados; cenário de 120 planetas e oito facções; exportação/importação de JSON com metadados; sem erros JavaScript nos testes. `test-results.json` contém os resultados das 24 combinações. `generator.js` contém o gerador utilizado e está embutido no HTML, não é necessário carregá-lo separadamente.

## Inspiração
Galaxy Forge e Map Designer de Sins of a Solar Empire: Rebellion: https://wiki.sinsofasolarempire.com/index.php/Galaxy_Forge e https://forums.sinsofasolarempire.com/375280/a-comprehensive-guide-to-the-sins-map-designer . Implementação original adaptada ao XWSG; não utiliza o formato .galaxy de Sins.
