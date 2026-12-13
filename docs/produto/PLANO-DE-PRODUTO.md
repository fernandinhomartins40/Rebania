# Rebania: plano de produto
> Gerado em 13/12/2026 a partir da auditoria FUSE e de pesquisa de mercado. Commit: 6a568b0. Para implementar com o Claude Code: comece pela seção 9.

## 1. Resumo em uma página

**O que é.** SaaS de gestão para pecuária de corte (cria, recria e engorda) com operação offline: identificação do animal (brinco, RFID, NFC, QR), manejos em três etapas (identificar, informar, confirmar), reprodução, sanidade com carência, estoque, Modo Curral para manejo contínuo, venda e compra, trato, financeiro, relatórios e um assistente de IA com créditos. Web/PWA, app nativo Expo e console da equipe para implantação e cobrança. Fonte: `README.md`, `docs/STATUS.md`.

**Para quem.** Pecuaristas de corte com equipe de campo (proprietário, gerente, peão, veterinário, administrativo), que hoje usam papel, planilha ou software antigo e sofrem com falta de sinal no curral. Fonte: `docs/referencia/Rebania_Modelo_de_Negocios_e_Implementacao.md` §3.

**Por que alguém pagaria.** Três motivos: (1) manejo no curral sem sinal e sem perder dado, (2) histórico confiável do animal que vira documento na venda e (3) a obrigatoriedade da identificação individual de bovinos que chega até 2032: a partir de 1º/1/2033 nenhum bovino sem identificação e cadastro oficial poderá ser movimentado no país ([Compre Rural, Portaria SDA/MAPA 1.331/2025](https://comprerural.com/boi-sem-identificacao-nao-podera-sair-da-fazenda-a-partir-de-2033-entenda-as-regras/)). Quem tiver o rebanho organizado por animal sai na frente.

**Estado atual em uma frase.** Tecnicamente muito avançado (isolamento entre fazendas testado, sync offline com 100 eventos sem perda, 126 testes de integração, console completo), publicado em www.rebania.com.br com uma demo, mas sem provedor de pagamento, sem preço aprovado, sem formulário de contato funcionando, sem teste em aparelho e sem cliente piloto (`docs/STATUS.md`, Pendente).

**Nota na matriz FUSE:** 83 (referência, classe C). Arquitetura 12/12, produto SaaS 12/12, segurança 18/18; testes 9/18 (sem E2E Playwright no CI) e completude 6/15.

**Recomendação: levar ao mercado, com reposicionamento leve.** Manter o produto e o nome, mas vender como "gestão de rebanho pronta para a rastreabilidade obrigatória, que funciona no curral sem sinal". Antes do lançamento amplo, rodar um piloto com o cliente inicial (P-07).

**Três próximos passos.**
1. Ligar a receita: provedor de pagamento (Asaas, como nos outros produtos da FUSE), tabela de preços aprovada e formulário de demonstração funcionando.
2. Trocar o deploy por senha por chave SSH (patch pronto no piloto) e testar o app em Android e iPhone físicos.
3. Piloto na fazenda do cliente inicial, medindo tempo por animal no Modo Curral contra o método atual.

## 2. Nome, marca e domínio

- **Domínio:** `rebania.com.br` com `www` (canônico) e `painel.rebania.com.br` no DNS, apontando para a VPS-B 72.60.10.112 (mapa DNS da FUSE). O subdomínio `painel` não aparece no código lido (inventário FUSE, pendência); hoje o console abre em `/console`.
- **Nome:** fica Rebania.
- **O nome combina?** Sim, muito bem. Junta "rebanho" com sonoridade de marca, é curto e fácil de pronunciar no campo. A tagline "Sua fazenda em dia." (`docs/referencia/...` §14) comunica organização. Risco: o modelo de negócios registra que não houve consulta ao INPI (linha 10 do documento de referência). Fazer a busca de anterioridade antes de investir em marketing.
- **Sugestão:** usar `painel.rebania.com.br` para o app logado (separa landing de produto e simplifica cache e CSP) ou remover o registro do DNS para não deixar subdomínio sem uso.

## 3. O que o produto faz hoje

Stack: pnpm + Turborepo, Fastify, Prisma 7 + PostgreSQL 16 (78 modelos, `organizationId` com FKs compostas), React + Vite PWA com IndexedDB, Expo SDK 57 com SQLite, fila em PostgreSQL. Evidências abaixo são de `docs/STATUS.md` e dos caminhos citados.

| Módulo | O que faz | Evidência |
|---|---|---|
| Autenticação | Cookie httpOnly com anti-CSRF no web, access de 15 min + refresh rotativo no mobile, convites com hash, passkeys (digital, Face ID) no web | `apps/api/src/modules/auth.ts`, `passkeys.ts`; testes `auth.test.ts`, `passkeys.test.ts` |
| Isolamento entre clientes | Leitura e escrita cruzadas viram 404 em todos os módulos; FKs compostas impedem referência entre organizações | `apps/api/test/tenant-isolation.test.ts`; `CLAUDE.md` (regra de tenant) |
| Rebanho | Cadastro mínimo, edição com versão, movimentação com data efetiva, pesagem com alerta, troca de brinco preservando histórico, busca por identificador, lotes e pastos | `apps/api/src/modules/animals`; `apps/web/src/pages/{Herd,Animal,Weigh,Move,Retag,Places}.tsx` |
| Identificação | Brinco, RFID ISO 11784/11785 de 15 dígitos, NFC, QR; leitura de QR pela câmera (ZXing em WebAssembly offline no iPhone) | `packages/domain/src/identifiers.ts`; `apps/web/src/pages/Identify.tsx` |
| Fotos e importação | Upload retomável com sha256, derivados sem EXIF, importação CSV com prévia | `apps/api/src/modules/media.ts`, `imports.ts` |
| Reprodução | IA, monta, repasse, diagnóstico, previsão de parto, nascimento, desmama, estações e protocolos | `apps/api/src/modules/repro`; `apps/web/src/pages/repro` |
| Sanidade e estoque | Produtos, lotes e validade, aplicação em grupo, carência com fonte, tratamentos, exames, calendário, sêmen | `apps/api/src/modules/health`; `apps/web/src/pages/health` |
| Modo Curral | Manejo contínuo offline com leitor em modo teclado, supressão de leitura repetida, ID desconhecido, retomada | `apps/web/src/pages/curral`; `apps/mobile/src/screens/Curral.tsx`; `packages/hardware` |
| Comercial e financeiro | Venda atômica com bloqueio por carência, compra que cadastra animais, morte e transferência, trato com custo médio, contas a pagar e receber, relatórios com CSV | `apps/api/src/modules/commerce`; `apps/web/src/pages/commerce` |
| Profundidade | Confinamento, abate (retorno do frigorífico), DRE gerencial, pastagem, patrimônio, ocorrências | `apps/api/src/modules/depth.ts`; `apps/web/src/pages/depth` |
| Sync offline | Outbox, 100 eventos offline sem perda, conflito sem sobrescrever, pull por cursor | `packages/sync-core`; `apps/api/test/sync.test.ts` |
| Assistente de IA | Gateway neutro com DeepSeek (simulado em teste), ferramentas presas à fazenda, rascunho com confirmação humana, créditos com livro-razão imutável | `packages/ai-gateway`; `apps/api/src/modules/ai`; `ai-credits.test.ts` |
| Console da plataforma | Equipe com papéis e TOTP, clientes, implantação por CPF/CNPJ, contratos, planos versionados, cobrança automática com somente leitura após 15 dias de atraso, chamados, auditoria | `apps/web/src/pages/console`; `apps/api/src/modules/platform`; `console.test.ts` |
| App nativo | Hoje, Rebanho, Passaporte, Cadastro, Pesagem, Movimentação, Modo Curral, Aplicação, Nascimento, Trato, Saída, Ocorrência, Agenda | `apps/mobile/src/screens` |
| Landing | Composição das pranchas, acessível (axe sem violações), formulário desabilitado | `apps/web/src/pages/landing`; DECISIONS P-06 |
| Operação | Métricas Prometheus, runbooks, backup e restauração verificada, deploy GHCR → VPS com rollback automático | `apps/api/src/modules/metrics.ts`; `docs/runbooks`; `.github/workflows/deploy.yml` |

**No ar:** www.rebania.com.br respondeu em 11/12/2026; seed de demonstração rodado em produção em 11/10/2026 com 5 perfis e 12 animais (`docs/STATUS.md`). O último commit (6a568b0, 11/12/2026) reverteu o conector Fuse Admin v1 porque o deploy não alcançou a VPS.

## 4. O que falta ou está quebrado

| Item | Evidência | Gravidade |
|---|---|---|
| Deploy por senha root da VPS (`VPS_PASSWORD`) | `docs/STATUS.md` (CD); backlog FUSE P0; patch `dcbcd77` pronto e não enviado | P0 |
| Último deploy não chegou à VPS (motivo do revert de 11/12) | `git log` 6a568b0 | P0 (investigar) |
| Sem provedor de pagamento: créditos e mensalidades só por baixa manual | DECISIONS P-02; `docs/STATUS.md` | P1 |
| Nenhum preço aprovado | DECISIONS P-01 | P1 |
| Formulário da landing desabilitado: nenhum lead entra | DECISIONS P-06; `apps/web/src/pages/landing/copy.json` ("Solicitar demonstração") | P1 |
| E-mail só sai depois de configurar o Velomail no console | `docs/STATUS.md` (pendências do console) | P1 |
| IA nunca chamada contra a API real | `docs/STATUS.md` (Provedores) | P2 |
| App nativo nunca rodou em aparelho; reprodução, estoque, venda, financeiro e relatórios só no navegador | `docs/STATUS.md` (Pendente) | P1 |
| NFC, leitores BLE e OCR de brinco não implementados; nenhum hardware homologado | DECISIONS P-03 | P2 |
| Sem E2E Playwright no CI (só roteiros manuais) | Matriz FUSE, testes 9/18 | P2 |
| Sem cadastro autônomo: toda conta nasce por implantação no console | `docs/STATUS.md` (console); `apps/api/src/lib/provision.ts` | P2 (decisão comercial) |
| Nenhuma ligação com rastreabilidade oficial (PNIB, SISBOV, GTA); GTA é só campo de texto opcional | `apps/web/src/pages/commerce/Sale.tsx` linha 324 | P1 (oportunidade) |
| `STATUS.md` desatualizado (12/10/2026) e contraditório sobre o deploy | `docs/STATUS.md` diz "nada foi publicado" e também que a demo rodou em produção | P2 |
| Somente leitura por atraso aparece como "sem conexão" no app | `docs/STATUS.md` (pendências do console) | P2 |
| Piloto sem entrevista nem dados reais | DECISIONS P-07 | P1 |

## 5. Pesquisa de mercado

### 5.1 Público e problema
- **Tamanho:** rebanho bovino de 238,2 milhões de cabeças em 2024, segundo maior da série histórica (IBGE PPM, [CNN Brasil](https://www.cnnbrasil.com.br/agro/populacao-de-gado-no-brasil-e-12-maior-do-que-a-de-pessoas-diz-ibge/)). O número de propriedades de corte não foi encontrado com fonte nesta pesquisa.
- **Problema:** registrar manejo no curral, com sol, poeira e sem sinal; consolidar dados de peão, veterinário e escritório; provar a carência na venda; e agora se preparar para a identificação individual obrigatória.
- **Rastreabilidade (PNIB):** até 31/12/2026 os estados integram sistemas à base nacional; 2027 a 2029, animais vacinados contra brucelose e protocolos privados; 2030 a 2032, o restante do rebanho; a partir de 1º/1/2033, proibido movimentar bovino sem identificação e cadastro oficial. Brinco de 15 dígitos começando por 076 ([Compre Rural](https://comprerural.com/boi-sem-identificacao-nao-podera-sair-da-fazenda-a-partir-de-2033-entenda-as-regras/)). Documento oficial do MAPA: [PNIB](https://www.gov.br/agricultura/pt-br/assuntos/sanidade-animal-e-vegetal/saude-animal/rastreabilidade-animal/pnib-1/PNIBVersofinalDEFESOELEITORAL.pdf).

### 5.2 Concorrentes
Preços vistos em 12 e 13/12/2026.

| Nome | País | O que faz | Preço público | Ponto forte | Ponto fraco | Fonte |
|---|---|---|---|---|---|---|
| Leigado | BR | Leite e corte, web e app, reprodução, sanidade, financeiro, estoque, nutrição, leitura de brinco eletrônico | Corte 300: R$ 149,90/mês (300 animais); Corte 500: R$ 199,90 (500 animais, 2 propriedades); licença R$ 340 + implantação R$ 340; teste de 15 dias | Preço transparente; usuários ilimitados | Custo inicial alto; recursos avançados exigem treino | [leigado.com.br/planos-e-precos](https://leigado.com.br/planos-e-precos), [Finagro](https://finagro.app/melhores-aplicativos-de-gestao-rural) |
| JetBov | BR | Cria, recria, engorda, curral, pasto, assistente de IA por áudio | Sob consulta | Balança e RFID, IA por voz | Preço não publicado, exige demonstração | [Finagro](https://finagro.app/melhores-aplicativos-de-gestao-rural); referência S1 a S4 do repo |
| iRancho | BR | Corte, confinamento, balanças e RFID | Sob consulta | Módulo de confinamento | Sem app para iPhone (abre no navegador) | [Finagro](https://finagro.app/melhores-aplicativos-de-gestao-rural) |
| Ideagri | BR | Corte e leite, reprodução, IATF | Sob consulta, varia por animais ativos; teste de 30 dias | Profundo em reprodução | Custo difícil de prever | [Finagro](https://finagro.app/melhores-aplicativos-de-gestao-rural) |
| FINAGRO | BR | Rebanho, lavoura e dinheiro em um app | Grátis (50 animais); R$ 29,90 a R$ 199,90/mês | Barato, offline | Sem balança integrada, sem nota fiscal | [finagro.app](https://finagro.app/melhores-aplicativos-de-gestao-rural) |
| Aegro | BR | Gestão agrícola com financeiro por cabeça | Plano grátis; pagos não publicados | Emite NF-e do produtor | Foco agrícola | [Finagro](https://finagro.app/melhores-aplicativos-de-gestao-rural) |
| GerBov, Esteio, Agrare, Checkplant | BR | ERPs e gestores rurais | Sob consulta | Suporte em português | Preço escondido | [Portal Software](https://portalsoftware.com.br/blog/melhores-softwares-de-gestao-pecuaria-para-pmes-em-2026) |
| CattleMax | EUA | Inventário, reprodução, sanidade, pastos | Não consultado nesta etapa | Referência internacional | Sem foco no Brasil | Referência S12 a S15 do repo |

### 5.3 Tamanho e tendências
- Rebanho de 238,2 milhões de cabeças (fonte acima). Se o Rebania atingisse 0,1% do rebanho com ticket médio de R$ 1 por cabeça por ano, seriam ~R$ 238 mil/ano (cálculo inferido para ordem de grandeza, não é número de fonte).
- **Tendências:** rastreabilidade individual obrigatória (PNIB, até 2032); brinco eletrônico e balança integrada viram padrão (Leigado, JetBov, iRancho); IA por voz no campo (JetBov); operação offline como requisito (FINAGRO, Leigado).

### 5.4 O que faz o cliente pagar e o que reclama dos concorrentes
- **Paga por:** ganho de peso visível por lote, controle de vacinação e carência, organização para vender melhor, menos papel no curral, e agora estar em dia com a rastreabilidade.
- **Reclama de:** preço "sob consulta" (JetBov, iRancho, Ideagri, GerBov), custo de entrada alto (Leigado com R$ 680 de licença e implantação), falta de app no iPhone (iRancho), curva de aprendizado (Leigado, GerBov), peso digitado sem balança (FINAGRO). Fonte: avaliações da [Finagro](https://finagro.app/melhores-aplicativos-de-gestao-rural) e do [Portal Software](https://portalsoftware.com.br/blog/melhores-softwares-de-gestao-pecuaria-para-pmes-em-2026), que são de terceiros com interesse comercial.

### 5.5 Diferencial possível
1. **Pronto para o PNIB:** identificador de 15 dígitos já validado (`packages/domain/src/identifiers.ts`), histórico append-only e passaporte do animal. Falta: prefixo 076, exportação no formato da base oficial e alerta de animais sem identificação antes de movimentar.
2. **Curral sem sinal de verdade:** sync testado com 100 eventos offline, retomada após reinício e conflito sem sobrescrever (`sync.test.ts`), melhor do que "funciona offline" genérico.
3. **Venda que bloqueia carência** com exceção só do proprietário e auditoria (`commerce.test.ts`): segurança sanitária vendável ao frigorífico.
4. **Preço aberto e sem licença de entrada**, contra concorrentes "sob consulta".
5. **IA que só propõe** (rascunho com confirmação), com créditos claros.

## 6. Proposta de produto

**Posicionamento em uma frase.** "O Rebania organiza seu rebanho animal por animal, funciona no curral sem sinal e deixa sua fazenda pronta para a rastreabilidade obrigatória."

**Cliente ideal.** Fazenda de cria, recria ou engorda com 200 a 3.000 cabeças, pelo menos 2 pessoas no manejo, celular Android no campo, que vende para frigorífico e quer melhorar o ganho de peso e cumprir sanidade. Decisor: proprietário ou gerente.

**Proposta de valor.** Menos tempo por animal no curral; histórico que vale na venda; vacinas e carências sem esquecimento; preparação para o PNIB sem correria em 2030.

**Planos e preços sugeridos** (hipótese para o Charles; o modelo aprovado é implantação + mensalidade + créditos de IA, sem cobrança automática por cabeça, conforme o documento de referência §4; os limites abaixo são capacidade contratual, não cobrança por cabeça):

| Plano | Mensal sugerido | Capacidade | Lógica |
|---|---|---|---|
| Fazenda | R$ 199 | 1 fazenda, até 500 animais ativos, 5 usuários | Encosta no Leigado Corte 500 (R$ 199,90) sem licença de entrada |
| Fazenda Plus | R$ 449 | Até 3 fazendas, até 2.000 animais, 15 usuários, módulos de confinamento, abate e DRE | Para engorda e grupos médios |
| Grupo | Sob proposta (a partir de R$ 990) | Fazendas e animais acima disso, suporte dedicado | Contratos maiores |
| Implantação | R$ 0 no Fazenda com importação por planilha; R$ 990 com importação assistida e treinamento no local ou por vídeo | Remove o atrito de entrada |
| Créditos de IA | Pacotes de R$ 29 e R$ 79 (pré-pagos, sem renovação automática) | Seguir a fórmula do §4 do documento de referência: preço ≥ custo / (1 − margem) |

Teste grátis: 30 dias no plano Fazenda (Ideagri oferece 30, Leigado 15).

**Canais.** Revendas de brinco e balança (parceria: quem vende o brinco recomenda o software); veterinários e técnicos que atendem várias fazendas (conta de consultor com acesso concedido); sindicatos rurais e Senar; feiras regionais; conteúdo sobre PNIB ("o que muda na sua fazenda até 2033"); YouTube com vídeos do Modo Curral.

**Funil.** Landing com formulário de demonstração (hoje desligado) → contato por WhatsApp → demo com a organização fictícia → teste de 30 dias com importação da planilha → implantação → assinatura. Atalho: botão "Começar grátis" que cria a conta sozinha (decisão do Charles, item K na seção 11).

## 7. Inventário completo de melhorias

| ID | Área | Melhoria | Por que importa | Prior. | Esf. | Critério de pronto |
|---|---|---|---|---|---|---|
| R-01 | infraestrutura | Aplicar o patch de deploy por chave SSH com host fixado e remover `VPS_PASSWORD` | Senha root em secret é risco | P0 | P | Log do deploy mostra "SSH com a chave de deploy"; secret apagada |
| R-02 | infraestrutura | Investigar por que o deploy de 11/12 não alcançou a VPS | Deploy quebrado | P0 | P | Causa documentada e deploy verde |
| R-03 | infraestrutura | Backup cifrado com cópia fora da VPS e restore no ambiente real | Teste obrigatório 11 só local | P0 | M | Restore real conferido por contagem e hash |
| R-04 | vendas/cobrança | Integrar Asaas para mensalidade e créditos (webhook idempotente, como nos outros produtos) | Hoje só baixa manual | P1 | M | Fatura paga por Pix baixa sozinha; teste com eventos repetidos |
| R-05 | vendas/cobrança | Cadastrar a tabela de preços e pacotes aprovada no console | P-01 | P1 | P | Planos versionados publicados |
| R-06 | vendas/cobrança | Página pública de preços | Concorrentes escondem preço; vantagem | P1 | P | `/precos` com os planos e FAQ |
| R-07 | marketing/SEO | Ligar o formulário de demonstração com antispam e consentimento | P-06; nenhum lead entra | P1 | P | Lead chega ao console e ao e-mail; teste de antispam |
| R-08 | suporte | Configurar Velomail em produção | E-mails não saem | P1 | P | E-mail de convite e de senha entregues |
| R-09 | produto | Prefixo 076 e validação do identificador oficial do PNIB | Rastreabilidade | P1 | P | Tipo de identificador "oficial PNIB" com 15 dígitos e prefixo 076 testado |
| R-10 | produto | Painel de conformidade PNIB: animais sem identificação, prazos por fase e estado | Diferencial forte | P1 | M | Tela lista pendências por lote; regra por fase em `packages/domain` |
| R-11 | produto | Bloquear ou alertar saída de animal sem identificação oficial (configurável) | 2033 proíbe movimentação | P2 | M | Venda e transferência avisam; teste |
| R-12 | produto | Exportação no formato da base nacional ou do órgão estadual quando publicado | Integração oficial | P2 | G | Arquivo aceito por um órgão estadual (homologação) |
| R-13 | produto | GTA estruturada (número, origem, destino, finalidade, quantidade) em vez de texto livre | Documento exigido no trânsito | P2 | M | Campos validados e relatório de GTAs |
| R-14 | produto | Levar reprodução ao app nativo com offline | Pendente | P2 | G | Diagnóstico e protocolo offline com sync |
| R-15 | produto | Levar estoque, venda e compra ao app nativo | Pendente | P2 | G | Fluxos offline com rascunho |
| R-16 | produto | Relatórios e financeiro no app (leitura) | Proprietário quer ver no celular | P2 | M | Telas de leitura com cache |
| R-17 | produto | NFC nativo no Android | Leitura sem leitor externo | P2 | M | Leitura NFC no app com teste em aparelho |
| R-18 | produto | Leitores RFID por Bluetooth (BLE) e balanças homologadas | P-03 | P2 | G | 1 bastão e 1 balança homologados com roteiro |
| R-19 | produto | OCR de brinco pela câmera | Agiliza sem leitor | P3 | G | Acerto ≥ 95% em 200 fotos de teste |
| R-20 | produto | Ligar a IA real (DeepSeek) e medir custo por ação | Créditos sem custo real | P1 | M | Custo médio por ação registrado e tabela de créditos calibrada |
| R-21 | produto | Assistente por áudio no campo (fala → rascunho de manejo) | Concorrente tem (JetBov) | P2 | M | Áudio vira rascunho revisável |
| R-22 | produto | Indicadores de GMD por lote com metas e alerta | Valor percebido | P2 | M | Alerta quando GMD cair abaixo da meta |
| R-23 | produto | Integração com preço da arroba (indicador público) para estimar receita | Decisão de venda | P3 | M | Valor do dia com fonte exibida |
| R-24 | produto | Conta de consultor (veterinário ou técnico com várias fazendas) | Canal de venda | P2 | M | Consultor vê fazendas concedidas, cada leitura auditada |
| R-25 | onboarding | Cadastro autônomo com teste de 30 dias (opcional ao modelo de implantação) | Escala de vendas | P2 | M | Conta criada sem a equipe; console continua controlando |
| R-26 | onboarding | Importação de planilha com modelos de JetBov, Leigado e planilhas comuns | Migração | P1 | M | 3 modelos importados com prévia |
| R-27 | onboarding | Tour guiado na primeira entrada (fazenda, equipe, primeira tarefa) | Ativação | P2 | P | Tour com etapas concluídas registradas |
| R-28 | UX | Mostrar "conta em somente leitura" em vez de "sem conexão" | Pendência do console | P1 | P | Mensagem correta no app e no web |
| R-29 | UX | Modo de alto contraste para sol forte | Uso no campo | P2 | P | Tema validado com contraste AAA |
| R-30 | UX | Teste de usabilidade com peões (tempo por animal) | Prova do diferencial | P1 | M | Relatório com tempo médio por animal |
| R-31 | qualidade | Testes em Android e iPhone físicos (testes 6, 11 e 12) | Nunca rodou | P1 | M | Relatório com versão do SO e fotos |
| R-32 | qualidade | E2E Playwright no CI para os roteiros hoje manuais | Matriz 9/18 | P2 | M | Roteiros convite → pesagem → sync rodando no CI |
| R-33 | qualidade | Atualizar `docs/STATUS.md` para o estado real | Documento contraditório | P1 | P | Data atual e seção de deploy correta |
| R-34 | qualidade | Builds EAS e conta Expo | P-05 | P1 | M | Build de loja gerado |
| R-35 | mobile | Publicar nas lojas (ficha, capturas, conta de revisão) | Distribuição | P2 | M | App aprovado nas duas lojas |
| R-36 | segurança | Revisar o conector Fuse Admin antes de reaplicar | Revertido | P2 | P | Conector com teste e deploy verde |
| R-37 | segurança | Rotação das senhas de demonstração e limite de uso da demo | Demo em produção | P2 | P | Senha trocada e demo limitada |
| R-38 | LGPD | Política de privacidade e termos revisados (dados de pessoas e fazendas) | Venda B2B | P1 | M | Textos revisados e publicados |
| R-39 | LGPD | Contrato de tratamento de dados no aceite da implantação | LGPD | P1 | P | Aceite com versão registrada |
| R-40 | infraestrutura | Decidir o uso de `painel.rebania.com.br` | Subdomínio sem uso | P2 | P | Subdomínio servindo o app ou removido |
| R-41 | infraestrutura | Monitor externo de disponibilidade | Sem alerta | P1 | P | Alerta em até 5 min |
| R-42 | infraestrutura | Medir limites de CPU e RAM na VPS | P-04 | P2 | P | Medição registrada no runbook |
| R-43 | marketing/SEO | Conteúdo sobre PNIB e rastreabilidade (guia e calculadora de prazos) | Atração orgânica | P1 | M | Guia publicado com fontes oficiais |
| R-44 | marketing/SEO | Vídeos curtos do Modo Curral e do passaporte | Prova visual | P2 | M | 5 vídeos publicados |
| R-45 | marketing/SEO | SEO para "software gestão gado de corte", "controle de rebanho app" | Busca | P2 | M | Páginas com meta tags e schema |
| R-46 | vendas/cobrança | Parceria com revendas de brinco e balança | Canal | P2 | M | 1 parceiro assinado |
| R-47 | vendas/cobrança | Programa para técnicos e veterinários (comissão recorrente) | Canal | P3 | M | Painel do parceiro |
| R-48 | suporte | Suporte por WhatsApp com horário e base de ajuda | Produtor prefere conversa | P1 | P | Canal publicado e 20 artigos |
| R-49 | suporte | Chamados no app nativo (hoje só web) | Pendência do console | P3 | M | Abrir chamado pelo app |
| R-50 | produto | Calendário sanitário por estado (campanhas de vacinação oficiais) | Valor e conformidade | P2 | M | Calendário por UF com fonte |
| R-51 | produto | Relatório de venda para o frigorífico (lista com identificação, carência e histórico) | Valoriza o lote | P2 | M | PDF do lote gerado |
| R-52 | produto | Integração com abate: importar romaneio do frigorífico | Já tem o módulo, falta importar | P3 | M | Arquivo de romaneio importado |
| R-53 | produto | Pastagem com mapa (perímetro dos pastos) | Concorrente tem (JetBov) | P3 | G | Desenho de pastos com área |
| R-54 | qualidade | Avaliação do assistente de IA com casos reais | Qualidade da IA | P2 | M | Conjunto de 50 casos com taxa de acerto |
| R-55 | vendas/cobrança | Nota fiscal de serviço automática da mensalidade | Cliente PJ exige | P2 | M | NFS-e emitida a cada pagamento |
| R-56 | produto | Exportação completa dos dados da fazenda | Confiança | P1 | P | ZIP com CSV e mídia |

## 8. Roteiro em fases

### Fase 0: arrumar a casa (1 semana)
- **Objetivo:** deploy seguro e documento de estado verdadeiro.
- **Itens:** R-01, R-02, R-03, R-08, R-33, R-41.
- **Critério de saída:** deploy por chave verde; backup cifrado com restore real; e-mail saindo; STATUS atualizado.

### Fase 1: produto vendável mínimo (3 a 4 semanas)
- **Objetivo:** cobrar, captar lead e provar no campo.
- **Itens:** R-04, R-05, R-06, R-07, R-09, R-10, R-20, R-26, R-28, R-30, R-31, R-34, R-38, R-39, R-43, R-48, R-56.
- **Critério de saída:** fatura paga baixa sozinha; formulário gera lead; piloto com tempo por animal medido; app testado em aparelho físico.

### Fase 2: lançamento (4 a 8 semanas)
- **Objetivo:** 10 fazendas pagantes e app nas lojas.
- **Itens:** R-11, R-13, R-14, R-15, R-16, R-17, R-21, R-22, R-24, R-25, R-27, R-29, R-32, R-35, R-36, R-37, R-40, R-42, R-44, R-45, R-46, R-50, R-51, R-54, R-55.
- **Critério de saída:** 10 fazendas pagantes; app aprovado nas lojas; 1 parceiro de brinco ou balança.

### Fase 3: crescimento
- **Itens:** R-12, R-18, R-19, R-23, R-47, R-49, R-52, R-53.
- **Critério de saída:** integração com órgão estadual homologada; 50 fazendas ativas.

## 9. Plano de execução para o Claude Code

Regras do repositório (de `CLAUDE.md`): nunca aceitar `organizationId` do cliente (usar `requireFarm`/`requireOrg`); toda tabela nova com `organization_id` e FK composta e caso em `tenant-isolation.test.ts`; histórico append-only; escritas de campo idempotentes com política de conflito em `packages/sync-core/src/policies.ts`; regras de negócio em `packages/domain` com teste; não exibir como disponível o que não existe; nunca `docker compose down -v`; antes de concluir, `pnpm format:check && pnpm turbo run typecheck lint test && pnpm test:integration` e atualizar `docs/STATUS.md`.

### Tarefa 1: deploy por chave SSH
- **Objetivo:** tirar a senha root do pipeline.
- **Fecha:** R-01, R-02.
- **Arquivos prováveis:** `.github/actions/ssh-vps`, `.github/workflows/deploy.yml`, `seed-demo.yml`, `.github/vps_known_hosts`, `docs/runbooks/deploy.md`.
- **Passos:** aplicar o patch `0001` do piloto (pasta `26-pilots` da FUSE) ou reescrevê-lo; documentar a criação da secret `DEPLOY_SSH_KEY`; investigar o log do deploy de 11/12.
- **Critério de aceite:** deploy verde com chave; com impressão de host errada, aborta.
- **Como testar:** script da ação com chave fictícia; execução real após o Charles criar a secret.
- **Prompt para o Claude Code:**
```
Leia CLAUDE.md, docs/STATUS.md (CD) e docs/runbooks/deploy.md. Troque o acesso à VPS por chave SSH dedicada com a chave de host fixada em .github/vps_known_hosts (StrictHostKeyChecking=yes, IdentitiesOnly, BatchMode, sem senha). Mantenha VPS_PASSWORD só como transição com aviso no log. Use uma ação composta reaproveitada por deploy.yml e seed-demo.yml. Investigue no histórico do workflow por que o deploy do commit do conector Fuse Admin não chegou à VPS e registre a causa em docs/DECISIONS.md. Não execute nada na VPS.
```

### Tarefa 2: cobrança pelo Asaas
- **Objetivo:** mensalidade e créditos pagos sem intervenção.
- **Fecha:** R-04, R-05, R-55 (parcial).
- **Arquivos prováveis:** `packages/saas`, `apps/api/src/modules/platform`, `apps/api/src/modules/webhooks.ts`, `apps/web/src/pages/console/Billing.tsx`, `apps/web/src/pages/ai/Plan.tsx`.
- **Passos:** adapter Asaas atrás da interface de cobrança existente (`BILLING_PROVIDER`); cliente e cobrança por fatura; webhook com `asaas-access-token` em tempo constante, idempotente; prefixo próprio em `externalReference` porque a conta Asaas é compartilhada com outros produtos (ignorar eventos sem o prefixo e responder 200).
- **Critério de aceite:** evento repetido não baixa duas vezes; evento de outro produto é ignorado; somente leitura volta ao normal após o pagamento.
- **Como testar:** testes de integração com eventos gravados; roteiro no sandbox.
- **Prompt para o Claude Code:**
```
Leia docs/DECISIONS.md (D-13, P-02) e docs/adr (ADR-011). Implemente o provedor de pagamento Asaas atrás da interface de cobrança já existente (BILLING_PROVIDER=asaas), para faturas de mensalidade e pedidos de créditos. Confira em docs.asaas.com os endpoints atuais e registre a versão. A conta Asaas é compartilhada com outros produtos: todo externalReference começa com "rebania:"; eventos sem esse prefixo recebem 200 e são ignorados. Webhook autenticado por asaas-access-token comparado em tempo constante; idempotente pelo id do evento e da cobrança. Pagamento confirmado baixa a fatura e libera a conta em somente leitura. Testes de integração com eventos repetidos e concorrentes. Rode format:check, turbo typecheck lint test, test:integration e atualize docs/STATUS.md.
```

### Tarefa 3: formulário de demonstração e página de preços
- **Objetivo:** captar leads e mostrar preço.
- **Fecha:** R-06, R-07.
- **Arquivos prováveis:** `apps/web/src/pages/landing/Landing.tsx`, `copy.json`, nova rota de leads em `apps/api/src/modules/customer.ts` ou módulo novo, console `Customers.tsx`.
- **Passos:** endpoint público com rate limit, honeypot e consentimento; lead aparece no console como cliente em estágio "lead"; página `/precos` lendo os planos versionados do console.
- **Critério de aceite:** lead gravado e e-mail enviado; spam simples barrado; preço exibido igual ao do console.
- **Como testar:** testes de integração do endpoint; axe sem violações.
- **Prompt para o Claude Code:**
```
Resolva P-06: crie POST /v1/public/leads (sem login) com validação Zod, limite por IP, honeypot, consentimento explícito e registro do texto do consentimento. O lead entra no console como cliente em estágio "lead" com nota append-only e dispara e-mail para a equipe pelo VeloMail. Ligue o formulário da landing (hoje desabilitado). Crie /precos lendo os planos publicados do catálogo versionado; se não houver plano publicado, a página diz que os preços estão em definição (honestidade de produto). Testes de integração e axe. Atualize docs/STATUS.md e DECISIONS P-06.
```

### Tarefa 4: rastreabilidade PNIB
- **Objetivo:** virar o diferencial de 2027 a 2033.
- **Fecha:** R-09, R-10, R-11, R-13.
- **Arquivos prováveis:** `packages/domain/src/identifiers.ts`, novo `packages/domain/src/traceability.ts`, `apps/api/src/modules/animals`, `apps/api/src/modules/commerce`, nova tela `apps/web/src/pages/Traceability.tsx`.
- **Passos:** tipo de identificador oficial (15 dígitos, prefixo 076); regras das fases do PNIB com fonte; painel de pendências por lote; aviso na venda e transferência de animal sem identificação oficial; GTA estruturada.
- **Critério de aceite:** testes de domínio para cada fase e para o prefixo; painel mostra contagem correta; nenhuma regra bloqueia sem configuração explícita da fazenda.
- **Como testar:** testes unitários de domínio e de integração; isolamento A×B com a tabela nova.
- **Prompt para o Claude Code:**
```
Leia packages/domain/src/identifiers.ts e a Portaria SDA/MAPA 1.331/2025 (PNIB) pela fonte oficial do MAPA. Implemente: (1) tipo de identificador "oficial" com 15 dígitos começando por 076, normalização e formatação; (2) packages/domain/src/traceability.ts com as fases do PNIB (2027-2029, 2030-2032, 1/1/2033) e a fonte em comentário; (3) painel de conformidade por fazenda e lote (animais sem identificação oficial, prazos); (4) aviso configurável na venda e transferência de animal sem identificação oficial; (5) GTA estruturada (número, UF, origem, destino, finalidade, quantidade) em vez do campo livre, com migração que preserva o texto antigo. Toda tabela nova com organization_id e FK composta, e caso novo em tenant-isolation.test.ts. Não declare integração oficial que não existe. Rode o portão completo e atualize docs/STATUS.md.
```

### Tarefa 5: mensagens corretas de somente leitura
- **Objetivo:** o produtor entende por que não registra.
- **Fecha:** R-28.
- **Arquivos prováveis:** `packages/sync-core`, `apps/web/src/offline`, `apps/mobile/src/lib`.
- **Passos:** código de erro específico do servidor para somente leitura; outbox mantém os itens e mostra a causa.
- **Critério de aceite:** com a conta em atraso, a tela mostra "conta em somente leitura, regularize o pagamento" e não "sem conexão".
- **Como testar:** teste do motor de sync e teste de tela.
- **Prompt para o Claude Code:**
```
Quando o servidor recusa escrita por conta em somente leitura (atraso de 15 dias), o indicador de sincronização mostra "sem conexão". Faça o servidor responder com um código específico (ex.: ACCOUNT_READ_ONLY), o sync-core guardar os itens sem descartar e marcar a causa, e o web e o app mostrarem a mensagem correta com o caminho para regularizar. Testes no sync-core e no web. Portão completo e STATUS.md.
```

### Tarefa 6: IA real com custo medido
- **Objetivo:** créditos com preço baseado em custo real.
- **Fecha:** R-20, R-54.
- **Arquivos prováveis:** `packages/ai-gateway`, `apps/api/src/modules/ai`, `apps/api/src/modules/metrics.ts`.
- **Passos:** chamar o DeepSeek em homologação com a chave do Charles; registrar tokens e custo por ação; conjunto de avaliação com 50 casos.
- **Critério de aceite:** relatório de custo médio por ação e taxa de acerto da avaliação.
- **Como testar:** `pnpm` do pacote de avaliação; métricas no `/v1/metrics`.
- **Prompt para o Claude Code:**
```
Prepare a IA para produção: crie em packages/ai-gateway um conjunto de avaliação com 50 casos de pecuária (consultas e rascunhos de manejo) com respostas esperadas, um comando para rodar contra o provedor configurado, e registre custo e tokens por ação nas métricas. Gere um relatório de custo médio por ação para o Charles calibrar a tabela de créditos (fórmula do documento de referência §4). Não grave chave no repositório.
```

### Tarefa 7: importação de planilhas de concorrentes
- **Objetivo:** migração em minutos.
- **Fecha:** R-26, R-56.
- **Arquivos prováveis:** `apps/api/src/modules/imports.ts`, `packages/domain/src/import.ts`, `apps/web/src/pages/Import.tsx`.
- **Passos:** mapeamento de colunas configurável com modelos prontos; prévia com erros por linha; exportação completa da fazenda.
- **Critério de aceite:** 3 modelos importados em teste com dados fictícios.
- **Como testar:** testes de domínio com planilhas de exemplo.
- **Prompt para o Claude Code:**
```
Amplie a importação CSV: mapeamento de colunas configurável, modelos prontos para planilha comum de controle de gado e para exportações típicas de outros softwares (use dados fictícios), prévia com erros por linha e confirmação. Acrescente a exportação completa da fazenda (CSV por entidade + mídia) em ZIP para o proprietário, auditada. Testes no domínio e integração. Portão completo e STATUS.md.
```

### Tarefa 8: E2E no CI
- **Objetivo:** subir a nota de testes.
- **Fecha:** R-32.
- **Arquivos prováveis:** `apps/web/e2e`, `.github/workflows/ci.yml`.
- **Passos:** transformar os roteiros manuais (convite → cadastro → pesagem online e offline → reconexão → passaporte; tour do console) em specs Playwright com o banco de teste.
- **Critério de aceite:** job novo verde no CI.
- **Como testar:** `pnpm --filter @rebania/web e2e` local e no CI.
- **Prompt para o Claude Code:**
```
Converta os roteiros manuais citados em docs/STATUS.md (convite -> cadastro -> pesagem online/offline -> reconexão -> passaporte; e2e/console-flow.mjs) em testes Playwright que rodam no CI contra a API real com PostgreSQL de serviço. Simule offline com o contexto do navegador. Adicione o job ao ci.yml. Portão completo e STATUS.md.
```

### Tarefa 9: atualizar STATUS e preparar o piloto
- **Objetivo:** documento confiável e roteiro de piloto.
- **Fecha:** R-30, R-31, R-33.
- **Arquivos prováveis:** `docs/STATUS.md`, novo `docs/runbooks/piloto.md`.
- **Passos:** corrigir data e seção de deploy; roteiro de medição de tempo por animal; roteiro de teste em aparelho.
- **Critério de aceite:** STATUS sem contradições; roteiros revisados pelo Charles.
- **Prompt para o Claude Code:**
```
Atualize docs/STATUS.md para o estado real do commit atual (deploy em produção, demo, conector revertido), sem contradições. Crie docs/runbooks/piloto.md com: medição de tempo por animal no Modo Curral contra o método atual da fazenda, coleta de feedback do peão e do gerente, e o roteiro de teste em Android e iPhone físicos (testes obrigatórios 6, 11 e 12). Não invente resultados.
```

### Tarefa 10: app nativo com reprodução e estoque
- **Objetivo:** fechar o campo sem navegador.
- **Fecha:** R-14, R-15.
- **Arquivos prováveis:** `apps/mobile/src/screens`, `packages/sync-core/src/policies.ts`.
- **Passos:** telas offline de diagnóstico, protocolo e baixa de estoque com políticas de conflito explícitas.
- **Critério de aceite:** testes do sync-core para as novas mutações; bundle Metro verde.
- **Prompt para o Claude Code:**
```
Leve ao app nativo (Expo) as jornadas de reprodução (diagnóstico, protocolo, inseminação) e de baixa de estoque, offline, usando o mesmo motor de sync. Defina a política de conflito de cada mutação em packages/sync-core/src/policies.ts (nada de last-write-wins universal) com testes. Remova da tela "funções de escritório" o que passar a existir no app. Portão completo e STATUS.md.
```

## 10. Métricas de sucesso
| Métrica | Meta | Como medir |
|---|---|---|
| Fazendas pagantes | 10 na Fase 2, 50 na Fase 3 | Console |
| Tempo por animal no Modo Curral | 30% menor que o método atual do piloto | Roteiro do piloto |
| Ativação (100 animais cadastrados e 1 manejo em 14 dias) | ≥ 60% | Sinais medidos no console |
| Uso semanal pelo campo | ≥ 3 dias por semana | Eventos de sync |
| Leads por mês do formulário | 30 | Console |
| Cancelamento mensal | ≤ 3% | Cobrança |
| Eventos de sync perdidos | 0 | Métricas de recibos |

## 11. Riscos, dependências e decisões do Charles
**Só o Charles pode fazer:**
1. Criar a secret `DEPLOY_SSH_KEY` e autorizar o push do patch de deploy (registro do piloto).
2. Aprovar preços, pacotes de créditos e o teste grátis (P-01).
3. Escolher e criar o provedor de pagamento (sugestão: Asaas, já usado na FUSE) e fornecer a chave.
4. Fornecer a chave da IA e aprovar o fornecedor (DeepSeek está escolhido; avaliar modelo fora da China se o cliente pedir).
5. Entrevistar o cliente piloto e obter planilha e equipamentos (P-07).
6. Contas das lojas e Expo (P-05); busca de marca no INPI.
7. Decidir: permitir cadastro autônomo ou manter só implantação pela equipe.
8. Decidir o uso do subdomínio `painel`.

**Riscos:** produtor resistente a tecnologia; conectividade no campo; hardware variado; concorrentes estabelecidos (JetBov, Leigado); regras do PNIB variam por estado e ainda estão sendo integradas até 31/12/2026.

## 12. Fontes
Consultadas em 12 e 13/12/2026.
- PNIB e cronograma (Compre Rural): https://comprerural.com/boi-sem-identificacao-nao-podera-sair-da-fazenda-a-partir-de-2033-entenda-as-regras/
- PNIB, documento do MAPA: https://www.gov.br/agricultura/pt-br/assuntos/sanidade-animal-e-vegetal/saude-animal/rastreabilidade-animal/pnib-1/PNIBVersofinalDEFESOELEITORAL.pdf
- Rebanho de 238,2 milhões (CNN Brasil, IBGE PPM 2024): https://www.cnnbrasil.com.br/agro/populacao-de-gado-no-brasil-e-12-maior-do-que-a-de-pessoas-diz-ibge/
- Leigado, planos e preços: https://leigado.com.br/planos-e-precos
- Comparativo de apps rurais (Finagro): https://finagro.app/melhores-aplicativos-de-gestao-rural
- Softwares de gestão pecuária (Portal Software): https://portalsoftware.com.br/blog/melhores-softwares-de-gestao-pecuaria-para-pmes-em-2026
- Documentos do repositório: `README.md`, `CLAUDE.md`, `docs/STATUS.md`, `docs/DECISIONS.md`, `docs/referencia/Rebania_Modelo_de_Negocios_e_Implementacao.md` (fontes S1 a S22 de 08/10/2026).
