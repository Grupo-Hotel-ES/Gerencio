# Guia de Apresentação — Gerêncio (Versão Final)

> **Duração alvo:** até 60 minutos (sugestão: 45–50 min de apresentação + teste ao vivo + 10 min de perguntas)  
> **Contexto:** Entrega final da disciplina de Engenharia de Software (UNIFESP)  
> **Objetivo do guia:** servir como roteiro completo de fala, divisão de blocos, apoio técnico e passo a passo do teste ao vivo na interface.

---

## 1. Visão geral e cronograma sugerido (60 min)

| Bloco | Tema | Tempo | O que mostrar |
| --- | --- | --- | --- |
| **1** | Ideia, problema e motivação | 6 min | Dor real de restaurantes, público-alvo e proposta do Gerêncio |
| **2** | Stack e tecnologias escolhidas | 7 min | Frontend, Backend, Banco, IA/Chatbot, Pagamentos, Mapas e Infra |
| **3** | Arquitetura do sistema | 8 min | Diagrama dos microsserviços, bancos separados (core vs. mock), Nginx e fluxos críticos |
| **4** | Passo a passo do desenvolvimento | 12 min | Evolução em fases: do schema e CRUDs até whitelabel, rotas, IA e CI/CD |
| **5** | Teste ao vivo na interface funcionando | 17 min | Demonstração ponta a ponta no navegador (e/ou app) com pedidos, estoque, rotas, motoboys e relatórios |
| **6** | Qualidade, testes automatizados e encerramento | 5 min | Suíte de integração real em Docker, deploy automatizado e lições aprendidas |
| **7** | Perguntas da banca / público | 5 min | Espaço para dúvidas técnicas e de produto |

> **Dica de ritmo:** se o grupo tiver 8 integrantes apresentando, cada pessoa pode assumir um bloco (ou dividir o Teste ao Vivo em 2 pessoas: uma opera a interface/mock e a outra narra o que acontece por baixo dos panos).

---

## 2. Roteiro detalhado por bloco

### Bloco 1 — Ideia e Motivação (6 min)

**Pontos-chave para falar:**
1. **O cenário real:** restaurantes pequenos e médios operam simultaneamente com vários canais de delivery (iFood, Rappi, 99Food, Keeta, Uber Eats), além de WhatsApp e atendimento presencial/balcão.
2. **Os 5 problemas práticos observados:**
   - **Múltiplas entradas de pedidos:** o atendente precisa olhar vários tablets/abas ao mesmo tempo.
   - **Atualização manual de estoque:** vendeu o último item no iFood ou no balcão e esqueceu de pausar nos outros apps → cancelamento, reclamação e perda de reputação na plataforma.
   - **Entregas demoradas e sem critério:** distribuição manual de pedidos sem considerar proximidade e organização de paradas.
   - **Frete distorcido:** muitas ferramentas calculam frete em linha reta (raio), ignorando ruas de mão única, desvios e barreiras geográficas; quem absorve a diferença é o restaurante.
   - **Falta de visão operacional e financeira:** dificuldade para enxergar faturamento por canal, pratos mais vendidos, clientes recorrentes e repasse dos motoboys.
3. **A solução — Gerêncio:**
   - Um painel único **whitelabel** (voltado para um restaurante próprio), multiplataforma (Web e Mobile), que centraliza pedidos de **6+ canais**, sincroniza estoque automaticamente nos dois sentidos, automatiza atendimento e pedidos no WhatsApp com IA local, gera links de pagamento, calcula frete/rotas reais por vias e controla entregas e ganhos de motoboys.
4. **Público-alvo:**
   - Principal: pequenos e médios restaurantes com 2 ou mais entregadores próprios.
   - Secundário: comércios locais multicanal (farmácias, mercados, papelarias etc.).

---

### Bloco 2 — Stack e Tecnologias (7 min)

Apresente a tabela abaixo explicando **o quê** foi usado e **por quê**:

| Camada | Tecnologias | Papel no projeto |
| --- | --- | --- |
| **Frontend** | React Native `0.86` + **Expo SDK 57** (`expo-router`) + React `19` + TypeScript | Base única de código para Web e Mobile (Android/iOS), com suporte a QR Code (`qrcode`), impressão/PDF (`expo-print`) e armazenamento seguro de sessão (`expo-secure-store` / `localStorage`) |
| **Mapas no Frontend** | OpenStreetMap + Leaflet (`iframe` na web e `react-native-webview` no app) | Visualização interativa de rotas e paradas sem depender de SDK pago de mapa no cliente |
| **Backend** | Node.js + **Express.js** + TypeScript (`pnpm` workspace) | Microsserviços leves por domínio compartilhando regras comuns via pacote interno `@geroncio/shared-db` |
| **Banco de Dados** | **PostgreSQL 16 + PostGIS** + **Prisma 5.22** | Integridade relacional, transações ACID (críticas para concorrência de estoque), 16 migrations versionadas |
| **Pagamentos** | **Stripe Checkout** (Cartão e Pix + Webhooks assinados) | Assinatura mensal do sistema e links de pagamento por pedido com confirmação automática |
| **Mapas e Frete** | **Nominatim** (geocodificação) + **OSRM** (roteamento pelas vias) + link **Google Maps** | Distância e duração reais por ruas para cotação de frete e exportação da rota para o motoboy |
| **Chatbot WhatsApp** | **Evolution API** (`v2.3.7`) + **n8n** + **Ollama** (`qwen3.5:4b`) | Gateway de WhatsApp, orquestração com debounce e sessão no Postgres, e LLM local rodando sem custo por token |
| **Mock das Plataformas** | Express 5 + Prisma 7 (`@prisma/adapter-pg`) + PostgreSQL separado (`:5433`) + React | Simula o "mundo externo" (iFood, 99Food, Keeta, Uber Eats, Rappi) com app do cliente e portal do restaurante |
| **Infra, Testes e CI/CD** | Docker & Docker Compose, **Nginx**, Let's Encrypt, `node:test`, GitHub Actions | Isolamento de serviços, proxy reverso com HTTPS e suíte de integração real contra Postgres em container |

---

### Bloco 3 — Arquitetura do Sistema (8 min)

Use o diagrama abaixo como guia visual na apresentação:

```mermaid
flowchart TB
    Usuario([Operador / Gerente / Admin]) --> Frontend[Frontend Expo Web & Mobile]
    Frontend -->|HTTPS / Proxy /svc/* + X-Geroncio-Publico| Nginx[Nginx Proxy Reverso]

    subgraph Backend["Backend (Microsserviços Docker + @geroncio/shared-db)"]
        Nginx --> Clientes[api-clientes :3001]
        Nginx --> Pedidos[api-pedidos :3002]
        Nginx --> Restaurantes[api-restaurantes :3003]
        Nginx --> Produtos[api-produtos :3004]
        Nginx --> Integracao[api-integracao :3005]
        Nginx --> Pagamentos[api-pagamentos :3006]
    end

    Clientes --> PG[(PostgreSQL + PostGIS :5432)]
    Pedidos --> PG
    Restaurantes --> PG
    Produtos --> PG
    Integracao --> PG
    Pagamentos --> PG

    Pedidos -->|Geocodificação e Rotas| Mapas[Nominatim + OSRM]
    Pagamentos -->|Checkout e Webhooks| Stripe[Stripe API]

    subgraph Chatbot["Profile Chatbot (WhatsApp + IA)"]
        Whats([Cliente no WhatsApp]) --> Evolution[Evolution API :8080]
        Evolution --> N8N[n8n :5678]
        N8N --> Ollama[Ollama LLM qwen3.5:4b :11434]
        N8N -->|Chamadas internas sem X-Geroncio-Publico| Pedidos
        N8N --> Pagamentos
        N8N --> PG
    end

    subgraph Mock["Simulador Externo (Mundo das Plataformas)"]
        MockUI[Mock Frontend :3000<br/>Cliente / e Portal /restaurante] --> MockAPI[Mock API :3333]
        MockAPI --> MockPG[(Postgres Mock :5433)]
    end

    MockAPI <-->|Webhooks de pedidos e Sync de estoque| Integracao
```

**4 decisões arquiteturais importantes para destacar:**
1. **Microsserviços por domínio com banco compartilhado via pacote interno (`@geroncio/shared-db`):**
   - Cada API (`api-clientes`, `api-pedidos`, `api-restaurantes`, `api-produtos`, `api-integracao`, `api-pagamentos`) tem seu próprio servidor Express, `Dockerfile` e porta.
   - O cliente Prisma, utilitários de autenticação (`auth.ts`), regras de cálculo de frete/rotas (`calculo-frete.ts`), lógica de baixa/verificação de pedidos (`pedidos.ts`) e resolução de cliente/restaurante ficam centralizados no pacote `@geroncio/shared-db`, evitando duplicação de regra de negócio.
   - *(Nota técnica caso perguntem: o repositório ainda mantém a pasta `api-funcionarios` de uma etapa inicial, mas as rotas ativas de entregadores/motoboys e ganhos foram consolidadas em `api-pedidos` para ficar junto da atribuição e cálculo das entregas).*
2. **Separação estrita entre Gerêncio e Mock:**
   - O `mock/` tem banco PostgreSQL próprio (`:5433`), schema próprio (Prisma 7) e frontend próprio (`:3000`), comunicando-se exclusivamente via HTTP/webhooks com o `api-integracao` (`:3005`) — exatamente como ocorreria com as APIs reais do iFood, Rappi ou 99Food.
3. **Autenticação controlada na borda (Nginx + `exigirLoginPublico`):**
   - Tokens HMAC-SHA256 assinados com `AUTH_SECRET` e senhas com `scrypt`, com 3 papéis (`administrador`, `gerente`, `operador`).
   - O Nginx adiciona o cabeçalho `X-Geroncio-Publico: 1` ao tráfego externo. Assim, chamadas vindas da internet exigem token válido, enquanto chamadas internas do Docker (como o n8n do chatbot falando com `api-pedidos`) e webhooks assinados (Stripe / plataformas) seguem seus próprios fluxos de validação.
4. **Confiabilidade de estoque e eventos (idempotência e concorrência):**
   - **Eventos duráveis (`EventoIntegracao`):** webhooks das plataformas são gravados antes do processamento com chave única (`[plataforma, eventoId]` e `[plataforma, pedidoIdExterno, tipo]`), protegendo contra reentrega duplicada.
   - **Sincronização bidirecional com reserva:** pedidos novos ainda não aceitos (`estoqueBaixado = false`) contam como reserva; o sincronizador (`sincronizador-estoque.ts`) propaga `quantidade - reservado` a cada 3 s para as plataformas, e alterações feitas no portal do restaurante voltam por webhook assinado (`POST /api/webhooks/catalogo`).
   - **Conferência no balcão (`em_verificacao`):** ao montar um pedido no caixa e clicar em *Verificar pedido*, o servidor reserva os itens em transação com `chaveVerificacao` (idempotência) e `versaoVerificacao` (controle otimista de concorrência), evitando vender a mesma última unidade para dois clientes ao mesmo tempo.

---

### Bloco 4 — Passo a Passo do Desenvolvimento (12 min)

Conte a história da evolução do projeto em ordem cronológica (baseada diretamente nas entregas do repositório):

1. **Fase 1 — Concepção, Pitch e Modelagem de Dados**
   - Definição do problema no pitch (`docs/Eng. Software - PITCH.pdf`), levantamento dos requisitos e modelagem inicial do banco relacional (`gerencioBD.brM3` → `schema.prisma`), com suporte geográfico no PostGIS.
2. **Fase 2 — Estruturação do Monorepo e Primeiros Microsserviços**
   - Organização em `pnpm` workspace (`backend/`, `frontend/`, `mock/`), criação do `@geroncio/shared-db`, Docker Compose com Postgres e implementação dos CRUDs iniciais (`api-restaurantes`, `api-produtos`, `api-clientes`, `api-pedidos`).
3. **Fase 3 — Simulador das Plataformas (Mock) e Integração**
   - Estudo de contratos reais (como o Swagger da 99Food em `docs/99food/swagger.yaml`) e criação do `mock/` com banco separado, formulário do cliente (`/`) e portal do restaurante (`/restaurante`).
   - Criação do `MapeamentoApp` e da `api-integracao` com recebimento de webhooks, validação de assinatura HMAC e sincronização automática de estoque nos dois sentidos.
4. **Fase 4 — Construção do Painel Operacional (Expo Web & Mobile)**
   - Construção do layout responsivo com sidebar/navegação compacta, telas de **Pedidos**, **Estoque** (com vínculo de IDs externos e arquivamento seguro sem quebrar histórico) e **Relatórios** (gráficos e exportação em PDF).
5. **Fase 5 — Logística Inteligente: Frete, Rotas e Motoboys**
   - Regras de frete no restaurante (taxa base, km inclusos, custo por km adicional, distância máxima) usando **Nominatim** + **OSRM** em vez de linha reta.
   - Tela de **Rotas** com mapa interativo OpenStreetMap/Leaflet, ordenação de até 10 paradas prontas e exportação direta para o **Google Maps** via QR Code / link, transicionando pedidos em lote para `saiu_para_entrega`.
   - Telas de **Motoboys** e **Ganhos**, com percentual de repasse, cálculo automático de `valorMotoboy` na entrega, extrato por período e quitação individual ou em lote.
6. **Fase 6 — Automação de Atendimento (WhatsApp + IA) e Pagamentos (Stripe)**
   - Subsistema de **Chatbot**: Evolution API + n8n (com debounce de 4 s na tabela `MensagemChatbot` e estado em `SessaoChatbot`) + Ollama (`qwen3.5:4b`) respondendo em JSON estruturado (`MENSAGEM`, `CARDAPIO`, `RESUMIR_PEDIDO`, `CONFIRMAR_PEDIDO`, `CONSULTAR_PEDIDO`, `LINK_PAGAMENTO`).
   - `api-pagamentos` com Stripe Checkout para assinatura do painel e geração de links de pagamento de pedidos (QR Code no painel ou link no WhatsApp), com baixa automática no aceite ao receber confirmação via webhook/retorno.
7. **Fase 7 — Whitelabel, Segurança, Clientes e Conferência do Caixa**
   - Conversão do sistema para modelo whitelabel (restaurante único) com login, papéis de acesso e configurações operacionais.
   - Cadastro de **Clientes** com reaproveitamento automático e proteção contra exclusão de cliente com histórico.
   - Fluxo de **Verificação do Pedido** no balcão (`em_verificacao`) para garantir integridade do estoque compartilhado entre caixa e delivery.
8. **Fase 8 — Testes de Integração Reais e Pipeline de Deploy (CI/CD)**
   - Criação da suíte `pnpm test:integracao` (PostgreSQL real em container descartável, HTTP real e testes de concorrência com `Promise.all`) e correção de regressões (como eventos Stripe fora de ordem).
   - Configuração do GitHub Actions (`.github/workflows/deploy.yml`) e `scripts/deploy.sh` para publicação automatizada na VPS com Nginx + HTTPS.

---

### Bloco 5 — Teste ao Vivo na Interface Funcionando (17 min)

Este é o momento principal de demonstração prática. Siga a preparação prévia e a sequência exata de ações abaixo.

#### 5.1 Preparação antes de entrar na sala (Checklist obrigatório)

Execute com antecedência para não perder tempo subindo containers ao vivo:

1. **Subir o backend completo (Postgres + APIs):**
   ```bash
   # Na raiz do projeto
   pnpm backend:docker
   ```
   *(Dica: se for demonstrar o `api-integracao` conversando com o mock localmente fora do Docker, ou se preferir rodar as APIs em modo watch no terminal para mostrar logs em tempo real, você também pode subir só o banco com `pnpm db` e rodar `pnpm backend` em um terminal dedicado).*
2. **Conferir se as migrations e o banco têm dados de demonstração:**
   - Produtos cadastrados e vinculados às plataformas no mock.
   - Pelo menos 2 motoboys disponíveis cadastrados em **Motoboys**.
   - Endereço do restaurante configurado em **Configurações** (necessário para o cálculo real de frete e traçado no mapa OSRM).
3. **Subir o Mock das Plataformas (em outro terminal):**
   ```bash
   pnpm mock
   ```
   - Verificar `http://localhost:3000` (app do cliente), `http://localhost:3000/restaurante` (portal do restaurante) e `http://localhost:3333`.
4. **Subir o Frontend Web:**
   ```bash
   cd frontend && pnpm web
   ```
   - Abrir em uma janela limpa do navegador com zoom confortável (100% ou 110%).
5. **(Opcional, se a máquina tiver RAM/GPU e for mostrar WhatsApp):**
   - Subir `pnpm chatbot` na raiz e manter o celular pronto para mostrar uma conversa ou o fluxo no n8n (`http://localhost:5678`).
6. **Conferir saúde das APIs antes de começar:**
   ```bash
   curl -s http://localhost:3001/health && echo
   curl -s http://localhost:3002/health && echo
   curl -s http://localhost:3003/health && echo
   curl -s http://localhost:3004/health && echo
   curl -s http://localhost:3005/health && echo
   curl -s http://localhost:3006/health && echo
   ```

#### 5.2 Roteiro passo a passo do Teste ao Vivo

Deixe duas abas lado a lado (ou alterne entre elas):
- **Aba 1:** Painel do Gerêncio (Frontend Expo Web)
- **Aba 2:** Simulador Mock (`http://localhost:3000` e `/restaurante`)

| Passo | Tela / Aba | O que fazer ao vivo | O que narrar enquanto executa |
| --- | --- | --- | --- |
| **1. Acesso e Whitelabel** | `/login` → **Configurações** | Entrar com `admin` / `admin123` (ou usuário configurado). Mostrar rapidamente a sidebar, o nome do restaurante e a aba **Configurações** (endereço base, regras de frete, percentual de repasse do motoboy e usuários/papéis). | "O sistema já opera em modo whitelabel autenticado. Essas regras de frete e endereço alimentam o cálculo real por rota viária." |
| **2. Estoque e Vínculo Multicanal** | **Estoque** + Mock `/restaurante` | Mostrar um produto já vinculado (ex.: com saldo visível e texto *"Nas plataformas: X un. • sincronizado às ..."*). Ajustar a quantidade no Gerêncio e clicar em salvar (ou **Sincronizar agora**), depois mostrar no portal do mock que o saldo atualizou. Mostrar também o botão de **Arquivar** (explicando que não apaga histórico de relatórios). | "A alteração feita aqui no painel propaga em segundos para as plataformas conectadas; se mudarem lá no portal, o webhook traz a atualização de volta." |
| **3. Pedido Chegando de Plataforma Externa** | Mock `/` → **Pedidos** | No app cliente do mock (`http://localhost:3000`), escolher uma plataforma (ex.: iFood ou Rappi), adicionar um produto vinculado e finalizar o pedido. Voltar ao painel do Gerêncio em **Pedidos** (ou aguardar o polling de 10 s). | "O pedido entra como `Novo` no painel único com o selo do canal. Enquanto ainda não foi aceito, o estoque já fica reservado nas outras plataformas." |
| **4. Pedido de Balcão com Verificação de Estoque** | **Pedidos** → *Novo Pedido* | Abrir o formulário de novo pedido no painel, escolher cliente (ou preencher novo), selecionar produto e clicar em **Verificar pedido**. Mostrar que ele entra em **Abertos · Em verificação** reservando o saldo. Em seguida clicar em **Confirmar pedido**. | "Mesmo que dois caixas tentem vender a última unidade ao mesmo tempo, a transação com chave de verificação impede estoque negativo ou venda duplicada." |
| **5. Fluxo de Preparo e Atribuição de Motoboy** | **Pedidos** | Aceitar o pedido (`Novo` → `Preparando`), atribuir um motoboy disponível e avançar para `Pronto`. *(Se o Stripe estiver configurado, mostrar também o botão **Gerar link de pagamento** exibindo o QR Code; se não estiver, explicar o modo demonstração).* | "Ao aceitar o pedido, consolidamos a baixa e acompanhamos toda a esteira até ficar pronto para entrega." |
| **6. Planejamento de Rota Real no Mapa** | **Rotas** | Ir em **Rotas**, onde os pedidos `Prontos` de entrega aparecem listados. Escolher/ordenar as paradas, clicar em calcular rota para exibir o trajeto traçado no mapa OpenStreetMap (OSRM) com distância e tempo reais, e clicar em **Exportar rota** para gerar o link/QR Code do Google Maps e mover os pedidos para `Em entrega`. | "Diferente do cálculo em linha reta, aqui o sistema geocodifica os endereços, traça pelas ruas reais no OSRM e entrega o link pronto do Google Maps no celular do motoboy." |
| **7. Finalização e Ganhos dos Motoboys** | **Pedidos** → **Motoboys** → **Ganhos** | Marcar o pedido como `Entregue`. Abrir **Motoboys** (mostrando status e cadastro) e entrar em **Ganhos**: filtrar por período, mostrar as entregas pendentes com o valor calculado automaticamente pelo percentual de repasse e quitar uma entrega (ou lote). | "Cada entrega concluída já gera o valor devido ao entregador conforme o percentual configurado, mantendo o histórico financeiro mesmo se o percentual mudar no futuro." |
| **8. Clientes e Relatórios** | **Clientes** → **Relatórios** | Passar rapidamente em **Clientes** (mostrando busca e pedidos vinculados). Ir em **Relatórios**, alternar entre *Hoje / 7 dias / Este mês*, mostrar faturamento por canal e ranking de produtos, e acionar a **exportação em PDF**. | "Fechamos o ciclo operacional com visão gerencial: quais canais vendem mais, quais pratos têm maior saída e relatório pronto para impressão/PDF." |

#### 5.3 Plano B (Contingências durante a demonstração)

- **Serviço externo de mapa lento/indisponível (Nominatim/OSRM):** mantenha um pedido já com `latitude` e `longitude` preenchidas (ou testado antes da apresentação) para evitar depender de geocodificação de um endereço novo na hora.
- **Stripe sem chaves configuradas no notebook da apresentação:** o sistema detecta `configurado: false` em `GET /api/pagamentos/config` e entra automaticamente em **modo demonstração** na tela de assinatura (`assinatura/pagamento`). Avise a banca de forma transparente que a integração Stripe está implementada e testada via webhooks na suíte automatizada.
- **Chatbot (Ollama/WhatsApp):** caso o notebook da apresentação não tenha memória livre (~4–5 GB para o `qwen3.5:4b`) ou chip de WhatsApp pareado na Evolution API, mostre a estrutura do workflow em `backend/chatbot/workflows/atendimento-whatsapp.json` ou um print/gravação curta prévia sem travar o fluxo principal da demo.

---

### Bloco 6 — Qualidade, Testes e Encerramento (5 min)

**Pontos objetivos para fechar com credibilidade técnica:**
1. **Suíte de testes de integração reais (`pnpm test:integracao`):**
   - Não usa mocks de banco nem de regra de negócio: sobe um container **PostgreSQL 16 exclusivo e descartável**, aplica todas as migrations do zero e dispara chamadas HTTP reais contra as APIs.
   - Cobre cenários críticos de concorrência (`Promise.all` disputando última unidade de estoque, dois webhooks iFood idênticos simultâneos, dupla confirmação do Stripe), assinaturas inválidas, regras de clientes, verificação do balcão e cálculo/quitação de ganhos de motoboys.
2. **Typecheck, Lint e CI/CD:**
   - `pnpm typecheck` no workspace do backend e `pnpm lint` no frontend.
   - Workflow no GitHub Actions (`.github/workflows/deploy.yml`) que roda os testes de integração e verificações a cada push na `develop` e publica na VPS Ubuntu via SSH + `scripts/deploy.sh` com Nginx e HTTPS (Let's Encrypt).
3. **Encerramento:**
   - Reforçar os ganhos da equipe em trabalhar com arquitetura em microsserviços, concorrência em banco transacional, integrações externas reais e padronização em engenharia de software.

---

## 3. Perguntas prováveis da banca (Cola rápida)

- **"Por que microsserviços se vocês compartilham o mesmo banco PostgreSQL?"**  
  Para separar responsabilidades, escalar/subir serviços de forma independente (ex.: `api-integracao` e `api-pagamentos` isolados do painel) sem perder transações ACID entre pedidos, itens e estoque, usando `@geroncio/shared-db` como camada única de schema e regras compartilhadas.
- **"Como garantem que dois pedidos simultâneos não deixem o estoque negativo?"**  
  Todas as baixas e verificações de balcão rodam dentro de transações do Prisma no PostgreSQL com validação atômica de saldo, reserva imediata para pedidos em verificação ou pendentes de aceite, e controle otimista de versão (`versaoEstoque` / `versaoVerificacao`). Isso é testado com `Promise.all` na suíte de integração.
- **"E se a plataforma externa enviar o mesmo webhook duas vezes?"**  
  O evento é persistido antes em `EventoIntegracao` com restrição de unicidade (`[plataforma, eventoId]` e `[plataforma, pedidoIdExterno, tipo]`) e o pedido também tem chave única `[app, pedidoExternoId]`, garantindo idempotência.
- **"Por que usar LLM local (Ollama) no chatbot em vez de uma API paga?"**  
  Privacidade dos dados dos clientes/restaurante, previsibilidade de custo (zero custo por mensagem/token) e controle estrito da saída em JSON via `format` do Ollama, mantendo todas as regras de preço e frete no backend (a LLM nunca inventa preço nem gera link de pagamento diretamente).
- **"Por que arquivar produtos em vez de deletar?"**  
  `ItemPedido` referencia `Produto` para manter integridade dos pedidos históricos e relatórios financeiros. O arquivamento (`arquivadoEm`) remove o item do cardápio ativo e envia estoque `0` para as plataformas, preservando o histórico.

---

## 4. Checklist final antes de subir no palco / ligar a apresentação

- [ ] Docker rodando e `pnpm backend:docker` (ou `pnpm db` + `pnpm backend`) saudável
- [ ] `pnpm mock` rodando (`http://localhost:3000` e `http://localhost:3000/restaurante`)
- [ ] Frontend web aberto (`cd frontend && pnpm web`) e logado no painel
- [ ] Pelo menos 2 motoboys disponíveis e 2 produtos vinculados às plataformas no estoque
- [ ] Endereço real do restaurante salvo em **Configurações** para o mapa OSRM funcionar no teste de Rotas
- [ ] Notificações do sistema operacional desativadas (modo "Não perturbe") e fonte do navegador legível para quem está assistindo
