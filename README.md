# Getnet Multi-Agent Support

Assistente de atendimento para lojistas Getnet, construído como uma orquestração de agentes sobre um grafo de estado. Uma única chamada `POST /chat` recebe a mensagem do lojista, e os agentes cooperam para devolver uma resposta útil, com fontes, em JSON.

**Vídeo de apresentação:** [youtu.be/lxfrS6Uuaew](https://youtu.be/lxfrS6Uuaew)

## Começo rápido

Precisa de Docker com pelo menos 8 GB de memória disponíveis (detalhes na [seção 2](#2-como-rodar)). O primeiro `up` baixa os modelos.

```bash
docker compose up -d --build
curl -s http://127.0.0.1:3000/health
curl -s http://127.0.0.1:3000/chat -H 'content-type: application/json' \
  -d '{"message":"What'"'"'s the difference between the Get Clássica and the Get Smart?","user_id":"cliente1988"}'
```

## Sumário

1. [Visão geral](#1-visão-geral)
2. [Como rodar](#2-como-rodar)
3. [Como testar](#3-como-testar)
4. [Estratégia de testes e integração](#4-estratégia-de-testes-e-integração)
5. [Arquitetura da orquestração](#5-arquitetura-da-orquestração)
6. [Decisões de projeto](#6-decisões-de-projeto)
7. [Fluxo de uma mensagem](#7-fluxo-de-uma-mensagem)
8. [Pipeline de RAG](#8-pipeline-de-rag)
9. [Prompts e uso de tools do LLM](#9-prompts-e-uso-de-tools-do-llm)
10. [Avaliação, observabilidade e guardrails](#10-avaliação-observabilidade-e-guardrails)
11. [Resultados dos testes](#11-resultados-dos-testes)
12. [Limitações e próximos passos](#12-limitações-e-próximos-passos)

## 1. Visão geral

**Problema.** Lojistas perguntam sobre produtos da Getnet (maquininhas, Pix, link de pagamento, antecipação), fazem perguntas gerais (clima, câmbio) e pedem dados da própria conta (quando cai o dinheiro, por que a maquininha não conecta, por que uma venda foi recusada). Cada tipo de pergunta pede uma fonte diferente, e nenhuma resposta pode inventar valor, data ou link.

| Agente | Responsabilidade |
|---|---|
| **Router** | Lê a mensagem e decide a rota, o plano de agentes (um agente ou uma sequência) e o idioma. |
| **Knowledge** | Responde com fontes: RAG nos sites da Getnet para produtos e serviços, busca web (SearXNG) para perguntas gerais. |
| **Support** | Consulta os dados do lojista por 3 tools (recebíveis, maquininhas, recusas), chamadas por function calling e validadas em código antes de executar. |
| **Personality** | Escreve a resposta final na voz da marca, sem mudar fatos; o código confere valores, datas e links. |

O grafo também tem nós determinísticos para chamado com atendente e para elogio, reclamação, esclarecimento e recusa.

**Roda sem chave de API.** Tudo sobe com Docker Compose: Postgres com pgvector, Ollama com modelos abertos (`qwen3:4b-instruct` para chat, `granite-embedding:278m` para embeddings), SearXNG para busca web e a API em NestJS. Trocar para outro provedor compatível com a OpenAI é só mudar variáveis de ambiente.

### Bônus do enunciado

| Bônus | Situação | O que existe |
|---|---|---|
| Quarto agente | parcial | a Personality é o quarto agente; o nó de atendente abre chamado com protocolo único. Falta um agente de escalonamento que resuma o caso e notifique um operador. |
| Guardrails | feito | máscara de dados sensíveis, recusa em duas camadas, citações conferidas, validação da resposta final (seção 10). |
| Handoff humano | parcial | pedido de atendente abre chamado; sem resposta na base, o lojista recebe a Central de Ajuda e a oferta de atendente. Falta oferecer o atendente também quando a resposta sai com sinais de baixa confiança (trechos pouco relevantes, texto de reserva). |
| Avaliação e observabilidade | feito | aceite automatizado, `trace_id`, log JSON, rastreio por agente e health por indicador (seção 10). |

### Spec Driven Development

Os artefatos ficam em `specs/`: a [constituição](specs/constitution.md) (10 princípios, como "o código decide, o LLM sugere"), a [spec](specs/001-core/spec.md) (23 requisitos em EARS, os casos de aceite e o rastreio de cada requisito até o teste que o cobre), o [plano técnico](specs/001-core/plan.md) (com todas as decisões e alternativas) e as [tarefas](specs/001-core/tasks.md).

## 2. Como rodar

### Pré-requisitos

- Docker com Compose v2 e cerca de 3 GB livres para os modelos, baixados no primeiro `up`.
- Pelo menos 8 GB de memória para o Docker, o que na prática pede um computador com 16 GB. No compose, os modelos rodam em CPU: o de chat ocupa cerca de 3,5 GB com contexto de 4096 tokens, e as respostas levam mais tempo. Com memória abaixo disso, o sistema pode encerrar o processo do modelo e a API responde 503; nesse caso, aponte o chat para outro provedor (variáveis abaixo).
- Portas livres em `127.0.0.1`: `3000` (API), `5432` (Postgres) e `8888` (SearXNG).

### Subir

```bash
docker compose up -d --build
```

A API fica disponível quando o healthcheck passa (o primeiro `up` espera o download dos modelos):

```bash
docker compose ps
curl -s http://127.0.0.1:3000/health
# {"status":"ok","info":{"database":{"status":"up"},"knowledge_base":{"chunks":1758,"status":"up"}},"error":{},"details":{...}}
```

| Serviço | Papel |
|---|---|
| `postgres` | Postgres 18 com pgvector: base de conhecimento, dados de demonstração e chamados (`127.0.0.1:5432`, usuário, senha e banco `getnet`). |
| `ollama` | Servidor de modelos, só na rede interna; uma geração por vez, as demais em fila. |
| `ollama-models` | Tarefa única: baixa os modelos, cria os aliases `getnet-chat` e `getnet-embed` (`infra/ollama/*.Modelfile`) e os carrega na memória. |
| `searxng` | Metabuscador da busca web (`127.0.0.1:8888`). |
| `prepare` | Tarefa única: migrations, seed de demonstração e carga do snapshot da base (`data/kb-snapshot.json.gz`). |
| `api` | NestJS em `127.0.0.1:3000`; sobe depois de `prepare` e `ollama-models`. |
| `test`, `eval`, `ingest` (perfis) | Suíte vitest, aceite promptfoo (seção 3) e regeneração da base (seção 8). |

### Exemplos de requisição

Contrato de entrada: `message` com 1 a 2000 caracteres; `user_id` com 1 a 64 caracteres em `[A-Za-z0-9_-]`, sem ser só dígitos. Os 10 cenários do enunciado, com a rota esperada:

```bash
chat() { curl -s http://127.0.0.1:3000/chat -H 'content-type: application/json' \
  -d "$(printf '{"message":"%s","user_id":"cliente1988"}' "$1")"; echo; }

chat "What's the difference between the Get Clássica and the Get Smart?"        # S1  knowledge_kb
chat "What's the weather forecast in Porto Alegre tomorrow?"                    # S2  knowledge_web
chat "When will the money from yesterday's sales be deposited?"                 # S3  support (get_receivables)
chat "Do I need a bank account to receive my sales via Pix?"                    # S4  knowledge_kb
chat "My card machine won't connect to the internet, what should I do?"         # S5  support → knowledge_help
chat "How does receivables advance (antecipação) work with Getnet?"             # S6  knowledge_kb
chat "What's the euro exchange rate today?"                                     # S7  knowledge_web
chat "My card machine is showing a transaction decline error."                  # S8  support → knowledge_help
chat "How many installments can I split a sale into with the crediário?"        # S9  knowledge_kb
chat "Can I sell through WhatsApp using the Payment Link?"                      # S10 knowledge_kb
```

### Resposta

Sempre HTTP 200 quando a requisição é válida: o desfecho de negócio está em `outcome`, não no status HTTP.

| Campo | Tipo | Significado |
|---|---|---|
| `answer` | string | Texto final, sem markdown. |
| `outcome` | `answered`, `clarification`, `not_found`, `handoff`, `refused` | Desfecho de negócio. |
| `language` | `pt` ou `en` | Idioma detectado da mensagem (a resposta sai nele). |
| `sources` | `[{ title, url, type, cited_text }]` | Só as fontes citadas; `type` é `site` (base da Getnet) ou `web`. |
| `ticket` | `null` ou `{ protocol, status }` | Chamado aberto (`opened`) ou já existente (`existing`). |
| `trace_id` | string | Identificador da requisição, também no header `x-trace-id`. |
| `debug` | objeto | Só com `DEBUG_RESPONSE=true` (ligado no compose de demonstração). Veja a seção 7. |

Exemplo do S5:

```json
{
  "answer": "Sorry about the trouble! Get Smart (GS-48213): offline, no Wi-Fi connection since <dd/mm/aaaa hh:mm>. To reconnect it, open the machine menu, ...",
  "outcome": "answered",
  "language": "en",
  "sources": [
    {
      "title": "Como configurar o Wi-Fi na sua maquininha Getnet",
      "url": "https://site.getnet.com.br/get-ajuda-configuracoes/como-configurar-o-wi-fi-na-sua-maquininha-getnet/",
      "type": "site",
      "cited_text": "<trecho da página que sustenta os passos>"
    }
  ],
  "ticket": null,
  "trace_id": "<uuid>"
}
```

Erros saem em RFC 9457 (`application/problem+json`), com `trace_id` e sem stack trace:

```json
{ "type": "https://getnet-agents.example/problems/validation-error", "title": "Invalid request", "status": 400,
  "detail": "The request body is invalid.", "instance": "/chat", "trace_id": "<uuid>",
  "errors": [{ "field": "user_id", "message": "user_id must not be only digits" }] }
```

| Status | `type` | Quando |
|---|---|---|
| 400 | `.../problems/validation-error` | Corpo inválido. |
| 503 | `.../problems/llm-unavailable` | Provedor de LLM fora. Vem com `Retry-After`. |
| 503 | `.../problems/dependency-unavailable` | Embeddings fora, ou um indicador do `/health` caiu. Vem com `Retry-After`. Busca web fora não vira erro: a pergunta sai como `not_found`. |
| 500 | `.../problems/internal-error` | Erro inesperado. |

### Variáveis de ambiente

Validadas com zod no `ConfigModule` ([`src/shared/infrastructure/config.ts`](src/shared/infrastructure/config.ts)).

| Variável | Padrão | Uso |
|---|---|---|
| `PORT` | `3000` | Porta HTTP da API. |
| `DATABASE_URL` | `postgres://getnet:getnet@postgres:5432/getnet` | Conexão do Postgres. |
| `LLM_BASE_URL` | `http://ollama:11434/v1` | Endpoint compatível com a OpenAI para o chat. |
| `LLM_API_KEY` | `ollama` | Chave do provedor (o Ollama ignora). |
| `LLM_MODEL` | `getnet-chat` | Modelo de chat. |
| `LLM_TIMEOUT_MS` | `120000` | Timeout de cada chamada ao LLM; o compose usa `300000`, por causa da fila em CPU. |
| `EMBED_BASE_URL` | `http://ollama:11434/v1` | Endpoint compatível com a OpenAI para embeddings. |
| `EMBED_MODEL` | `getnet-embed` | Modelo de embedding (768 dimensões, o mesmo do snapshot). |
| `SEARXNG_URL` | `http://searxng:8080` | Endereço do SearXNG. |
| `DEBUG_RESPONSE` | `false` | Inclui o `debug` no corpo; **nunca ligue em produção**. |
| `LOG_LEVEL` | `info` | Nível do log JSON. |

Para usar outro provedor compatível com a OpenAI, exporte `LLM_BASE_URL`, `LLM_API_KEY` e `LLM_MODEL` antes do `docker compose up`: o compose repassa essas variáveis para a API.

### Lojistas de demonstração

| `user_id` | Dados |
|---|---|
| `cliente1988` (Padaria Sol) | Vendas de ontem e de hoje (débito, crédito à vista e parcelado, Pix); Get Smart `GS-48213` **offline** no Wi-Fi e Get Clássica `GC-30577` online; recusas recentes com códigos reais da Getnet (`ADQ 4-91`, `ADQ 4-23`, `ADQ 1-50`). |
| `cliente2024` (Mercado Lua) | Sem vendas, Get Smart online, sem recusas. |

Qualquer outro `user_id` é lojista sem cadastro: perguntas de produto e gerais funcionam; dados de conta e chamado são recusados com o link da Central de Ajuda. As datas são relativas ao dia do `prepare`, no fuso de São Paulo; **se o dia virar, rode `docker compose run --rm prepare`** (os chamados são preservados).

## 3. Como testar

| Comando | O que roda |
|---|---|
| `docker compose --profile test run --rm --build test` | Suíte vitest completa: unidade, grafo com LLM falso e e2e contra o Postgres do compose. |
| `docker compose --profile test run --rm --build test npx depcruise src --config .dependency-cruiser.cjs` | Regras de arquitetura (seção 5). |
| `docker compose --profile eval run --rm eval` | Aceite promptfoo ([`eval/promptfooconfig.yaml`](eval/promptfooconfig.yaml)) contra a API com o modelo real: os 10 cenários do enunciado (S1 a S10) e 15 casos de borda (B1 a B15). |

Com Node 24 ou superior, os mesmos testes rodam por `npm test`, `npm run test:unit`, `npm run test:e2e` (com o Postgres em `127.0.0.1:5432`) e `npm run lint:deps`.

## 4. Estratégia de testes e integração

A pirâmide separa o que é determinístico do que depende do modelo, para que cada falha aponte uma causa.

| Camada | Arquivos | O que garante |
|---|---|---|
| **Unidade** | `src/**/*.spec.ts` | Toda regra de negócio em código puro, sem rede nem LLM: máscara (teste de propriedade), verificador de citações, idioma, precedência de rotas, RRF e reforço de produtos, "nenhuma entidade sem origem", fatiamento, crawler, validação das tools, formatador de valores e datas, protocolo de chamado, validação da Personality. |
| **Grafo com LLM e portas falsos** | `conversation.graph.spec.ts` | A orquestração sem a variação do modelo: rotas, plano e ordem real dos nós, `support → knowledge_help` só quando a tool acha problema, chamado único, lojista sem cadastro, máscara antes do Router. |
| **e2e com Postgres real** | `test/e2e/*.e2e.ts` | Nest e banco de verdade: migrations, seed idempotente, 10 pedidos simultâneos de chamado gerando um único protocolo, contrato do `POST /chat`, 400 e 503 em problem+json, recusa por regra sem chamar o LLM, `/health`. |
| **Aceite com o modelo real** | [`eval/promptfooconfig.yaml`](eval/promptfooconfig.yaml) | Qualidade ponta a ponta nos 10 cenários e 15 casos de borda (gíria e erro de digitação em cada agente, injeção, cartão, lojista sem cadastro, pergunta mista, clima sem cidade): rota, conteúdo (valores, datas, "48x"), idioma, tipo de fonte e nenhuma frase repetida. |

**Integração da orquestração.** O grafo é testado com fakes para cada aresta, inclusive as que não devem disparar; o e2e sobe a aplicação Nest inteira com o LLM trocado por um falso; e o aceite roda o sistema real em Docker. As asserções do aceite conferem a lista de agentes que de fato rodaram (`debug.executed`), então uma regressão que pule um agente falha mesmo que o texto pareça bom.

**Regressão de prompt e de modelo.** O aceite é a régua para qualquer mudança de prompt, modelo ou recuperação. As mensagens do aceite nunca viram exemplos nos prompts, para não vazar a avaliação.

## 5. Arquitetura da orquestração

### Grafo

```mermaid
flowchart LR
  IN([POST /chat]) --> M[máscara + idioma + cadastro]
  M --> R[router_agent]
  R -->|plano começa com knowledge_kb| K[kb_agent]
  R -->|knowledge_web| W[web_agent]
  R -->|support| S[support_agent]
  R -->|human| H[human_agent]
  R -->|praise / complaint / clarify / refuse| C[canned_agent]
  S -->|plano tem knowledge_help e handoff preenchido| KH[help_agent]
  S -->|plano tem knowledge_kb e parte de produto citada| KF[kb_followup_agent]
  S -->|senão| P[personality_agent]
  K --> P
  W --> P
  KH --> P
  KF --> P
  H --> P
  C --> P
  P --> OUT([máscara de saída + JSON])
```

| Agente | Faz | Não faz |
|---|---|---|
| Router | rota, plano de agentes (lista fechada), citações que justificam a decisão | responder |
| Knowledge | fatos do site ou da web, com fontes citadas, em texto neutro | tom, persona |
| Support | dados do lojista por tools; valores escritos em código; aciona o Knowledge quando acha um problema | tom, inventar argumento |
| Personality | a voz da resposta inteira | inventar ou mudar fato, número ou link |

### Comunicação entre agentes

Os agentes cooperam **só pelo estado compartilhado do grafo LangGraph**: nenhum agente chama outro.

1. Cada agente grava no estado um resultado estruturado: o texto da resposta, os dados exatos (valores, datas, status) e as fontes. A Personality pode reescrever o texto, mas não os dados.
2. Quando a tool mostra um problema (maquininha offline, venda recusada), o Support registra o assunto para o Knowledge buscar ajuda (`handoff`). Esse assunto é escrito pelo código a partir do dado, como "maquininha Get Smart não conecta Wi-Fi", nunca texto livre do LLM.
3. Depois do Support, o grafo segue para as páginas de ajuda quando há um problema registrado, para a base de produtos quando a mensagem também pergunta sobre um produto, ou direto para a Personality.
4. A Personality junta tudo numa resposta: o LLM escreve abertura, corpo e fechamento; o código insere os dados exatos sem alteração, remove frases repetidas e confere que todo número e link veio das fontes. Se a validação falhar duas vezes, sai um texto de reserva, montado pelo código com os mesmos dados.

### Camadas e módulos

Cada contexto delimitado é um módulo Nest em `src/modules`: conversa (orquestração), base de conhecimento, lojista, chamados e health, mais um núcleo compartilhado. Dentro de cada módulo, a dependência aponta só para dentro:

| Camada | Contém |
|---|---|
| `domain` | regras puras, sem framework |
| `application` | agentes, portas e o grafo |
| `infrastructure` | adaptadores: banco, LLM, busca, crawler |
| `interface` | controller e DTO |

Portas isolam o LLM, a busca, os dados do lojista e os chamados: trocar o Ollama, ou os dados fictícios pela API real de lojistas, é escrever um adaptador. O dependency-cruiser ([`.dependency-cruiser.cjs`](.dependency-cruiser.cjs)) garante essas regras: sem ciclos, domínio puro e cada módulo usando outro só pela interface pública.

## 6. Decisões de projeto

| Decisão | Alternativa considerada | Por quê |
|---|---|---|
| Grafo LangGraph explícito com plano validado em código | supervisor pronto, em que um agente chama outro | fluxo auditável, testável com fakes e com a ordem real dos nós visível no `debug` |
| Ollama local por API compatível com a OpenAI | API paga | roda sem chave; trocar de provedor é trocar variáveis |
| Busca híbrida (vetor + texto) com RRF | só vetor | nome de produto e código de erro (`ADQ 4-91`) precisam de casamento exato |
| Travas em código com citação conferida | só prompt | modelo pequeno erra rota e inventa argumento; a citação literal prova que o usuário escreveu aquilo |
| Personality com LLM e validação de fatos | template fixo | voz natural sem risco de mudar valor, data ou link |
| Snapshot versionado da base no repositório | crawl a cada `up` | subida determinística e independente da disponibilidade do site |
| Tools com `tool()` e `bindTools`, executadas pelo Support | agente pronto que executa as tools sozinho | o modelo só propõe; o código confere a citação, valida os argumentos e injeta o `user_id` |
| Peças consolidadas do LangChain e busca em SQL | retrievers prontos (`EnsembleRetriever`, `PGVectorStore`) | as peças prontas de busca são legadas ou iniciais; em SQL, a busca híbrida fica numa tabela só e permite a busca literal de códigos de erro |

As demais decisões, com alternativas, estão no [plano técnico](specs/001-core/plan.md#decisões).

## 7. Fluxo de uma mensagem

Sequência do S5, "My card machine won't connect to the internet, what should I do?":

```mermaid
sequenceDiagram
  participant U as Lojista
  participant API as POST /chat
  participant R as Router
  participant S as Support
  participant DB as MerchantRepository
  participant K as Knowledge (help)
  participant P as Personality
  U->>API: { message, user_id }
  API->>API: máscara, idioma (en), cadastro (cliente1988, região br)
  API->>R: mensagem mascarada
  R->>R: LLM propõe rota support e plano [support, knowledge_help], e o código valida o plano
  R-->>S: estado: decision
  S->>S: LLM propõe get_terminal_status com citação, e o código confere a citação e injeta o user_id
  S->>DB: terminals(cliente1988)
  DB-->>S: Get Smart GS-48213 offline (Wi-Fi)
  S-->>K: estado: facts + handoff { topic: "maquininha Get Smart não conecta Wi-Fi", reason: "terminal_offline" }
  K->>K: consultas + busca híbrida nas páginas de ajuda, geração com [n]
  K-->>P: estado: prose com passos + sources citadas
  P->>P: LLM compõe a resposta, e o código confere facts, números e links
  P-->>API: answer
  API-->>U: { answer, outcome: answered, sources, ticket: null, trace_id, debug }
```

O `debug` do S5 mostra a decisão e o caminho real:

```json
{
  "route": "support",
  "plan": ["support", "knowledge_help"],
  "executed": ["router", "support", "knowledge_help", "personality"],
  "decided_by": "llm",
  "masked": [],
  "steps": ["<um passo por agente: tokens, tool e citação conferida, trechos recuperados com score, travas que agiram>"]
}
```

Nunca entram no `debug`: prompt, resposta bruta do LLM e a mensagem do usuário (só os tipos de dado mascarados).

### Caminhos das outras rotas

| Rota | Plano | Caminho |
|---|---|---|
| `knowledge_kb` | `[knowledge_kb]` | Router → Knowledge (RAG) → Personality |
| `knowledge_web` | `[knowledge_web]` | Router → Knowledge (web) → Personality |
| `support` | `[support]` | Router → Support → Personality |
| `support` | `[support, knowledge_help]` | Router → Support → Knowledge nas páginas de ajuda → Personality |
| `support` | `[support, knowledge_kb]` | Router → Support → Knowledge com a parte de produto citada → Personality |
| `human` | `[human]` | Router → chamado (ou oferta, ou recusa sem cadastro) → Personality |
| `praise`, `complaint`, `unclear`, `unsafe` | um passo | Router → nó determinístico → Personality |

### Precedência aplicada em código

O Router (LLM) propõe rota, plano e citações; o código aplica, nesta ordem:

1. **Segurança**: padrões de injeção, vazamento de prompt, jailbreak e identificador de outro lojista são recusados por regra, antes do LLM.
2. **Atendente**: o pedido de atendente só abre chamado com o trecho citado e conferido na mensagem; sem ele, vira oferta. "Como abro um chamado?" é dúvida, não pedido.
3. **Getnet nunca vai para a web**: se a mensagem cita a Getnet ou um produto dela, a rota é a base da Getnet.
4. **Plano da lista fechada**: o plano proposto precisa estar na lista da rota; senão vale o padrão.

Saída inválida do LLM é refeita uma vez com o motivo; se falhar de novo, o caminho seguro é pedir esclarecimento.

## 8. Pipeline de RAG

### Ingestão

Roda fora do caminho da API, pelo perfil `ingest` do compose:

- **Fontes** ([`data/sources.json`](data/sources.json)): os sitemaps de site.getnet.com.br, com os produtos do Brasil, e de www.getnet.net/en, a fonte sugerida, que vale para qualquer região. URLs sem valor de fonte (homologação, formulários, páginas legais) são filtradas, e cada exclusão fica registrada.
- **Download e extração**: concorrência limitada e novas tentativas só em falha passageira; jsdom + Readability sem menu, rodapé e formulários, mantendo o banner da página, que traz, por exemplo, o código do erro nas páginas de ajuda.
- **Limpeza**: cópias exatas ficam só na página canônica, e linhas de template repetidas em 25% ou mais das páginas de uma fonte saem, porque competiriam com o conteúdo na busca.
- **Fatiamento**: `RecursiveCharacterTextSplitter`, trechos de até 900 caracteres com sobreposição de até 120, cada um começando por `Título: <página>`.
- **Cobertura verificada**: toda URL esperada precisa estar na base, ser cópia exata ou não existir na origem; senão a ingestão falha, lista as URLs e não grava snapshot. O relatório fica em [`data/kb-coverage.json`](data/kb-coverage.json).
- **Embeddings e snapshot**: cada trecho vira um vetor de 768 dimensões (modelo `getnet-embed`, pelo `OpenAIEmbeddings` do LangChain), e tudo vai para um arquivo compactado versionado no repositório (`data/kb-snapshot.json.gz`), cuja versão é um hash do conteúdo.

O repositório já traz o snapshot. Para regenerar a base a partir dos sites e carregá-la no banco:

```bash
docker compose --profile ingest run --rm --build ingest   # grava data/kb-snapshot.json.gz e data/kb-coverage.json
docker compose run --rm prepare                           # carrega a versão nova, se mudou
```

O `prepare` lê a pasta `data/` do repositório, então não precisa de rebuild. Se alguma página esperada falhar, a ingestão termina com erro e o snapshot anterior continua valendo.

### Armazenamento

- Uma tabela do Postgres (`kb_chunks`) guarda, para cada trecho, o texto, o vetor (pgvector) e uma coluna de busca textual sem acento, gerada pelo próprio banco e indexada.
- O `prepare` carrega o snapshot numa transação, só quando a versão mudou.

### Recuperação

1. **Planejador (LLM)**: até 3 consultas, corrigindo gíria e erro de digitação e usando os nomes oficiais dos produtos.
2. **Busca híbrida** por consulta: vetor (cosseno exato) e texto completo sem acento, filtrados pela região do lojista e pelo conteúdo global. Na busca por ajuda, o assunto registrado pelo Support e o código do erro entram como busca literal.
3. **Fusão** por Reciprocal Rank Fusion (k=60), dedupe e reforço ao trecho que cita todos os produtos da pergunta. Ficam os 6 melhores.

### Geração

- Os trechos entram numerados; o modelo responde só com eles, citando `[n]`. O código descarta citações inválidas e remove as marcas do texto.
- Com citação válida, a resposta sai como respondida (`answered`), com as fontes e o trecho que a sustenta; sem citação, sai como não encontrada (`not_found`), com o link da Central de Ajuda e a oferta de atendente.

### Busca web

- O LLM prepara a consulta e as entidades dela (lugar, data, moeda), e **toda entidade precisa de citação literal da mensagem**.
- Quando a resposta depende de um lugar (clima, horário local) e nenhum foi citado, o código pergunta "Em qual cidade ou região?".
- O SearXNG devolve os resultados, e a geração segue as mesmas regras de citação, com fontes `type: web`.

## 9. Prompts e uso de tools do LLM

### Prompts

| Agente | Prompt | Saída |
|---|---|---|
| Router | `ROUTER_PROMPT` em [`router.agent.ts`](src/modules/conversation/application/router.agent.ts) | `json_schema`: rota, plano e citações |
| Knowledge | `PLANNER_PROMPT`, `answerPrompt` e `WEB_QUERY_PROMPT` em [`knowledge.agent.ts`](src/modules/knowledge-base/application/knowledge.agent.ts) | consultas; resposta com `[n]`; entidades da busca web |
| Support | `SUPPORT_SYSTEM_PROMPT` em [`support.prompt.ts`](src/modules/merchant/application/support.prompt.ts) | chamada de tool |
| Personality | `PERSONA_CARD`, versionado, em [`persona.ts`](src/modules/conversation/application/persona.ts) | `json_schema`: abertura, corpo e fechamento |

- **Mensagem do usuário como dado**: entra delimitada em `<message>`, com o aviso de que é dado e não instrução.
- **Definições, ordem de decisão e exemplos** em gíria e com erro de digitação; a citação literal é pedida no próprio prompt para o código conferir.
- **Forma garantida, conteúdo conferido**: saída por `json_schema` estrito, validada com zod e refeita uma vez com o motivo; valores, datas, links e rota final são conferidos em código, não confiados ao prompt.

### Tools

Três tools definidas com `tool()` do LangChain, cada uma com nome, descrição e schema zod ([`tools.ts`](src/modules/merchant/domain/tools.ts)), e passadas ao modelo por `bindTools`. O modelo só propõe a chamada; quem executa é o Support:

| Tool | Parâmetros | Retorna |
|---|---|---|
| `get_receivables` | `day` (`today`, `yesterday`, `tomorrow` ou `null`), `quote` | vendas do dia por meio de pagamento e data de depósito |
| `get_terminal_status` | `quote` | maquininhas: modelo, série, conexão, online ou offline, último contato |
| `get_declined_transactions` | `quote` | recusas dos últimos 7 dias, com código Getnet e motivo |

- **Validação antes de executar**: tool conhecida, argumentos pelo schema e `quote` conferida na mensagem; chamada rejeitada é refeita uma vez, e sem chamada válida o Support pergunta qual dado o lojista quer.
- **`user_id` injetado pelo código**, nunca vindo do LLM.
- **Valores, datas e status escritos por um formatador em código**, em pt ou en, nunca pelo LLM.

A busca web também é usada como ferramenta do Knowledge: o LLM estrutura a consulta e o código confere a origem das entidades antes de chamar o SearXNG.

## 10. Avaliação, observabilidade e guardrails

### Avaliação

- Aceite promptfoo com asserções sobre o JSON: rota e plano lidos do `debug`, ordem dos nós, conteúdo, idioma, tipo de fonte, chamado e desfecho.
- Relatório de cobertura da ingestão (`data/kb-coverage.json`).

### Observabilidade

- **`trace_id`** por requisição, no corpo, no header `x-trace-id` e em toda linha de log da requisição.
- **Log JSON** (pino): uma linha por requisição com método, caminho, status, duração, rota, plano, desfecho e tipos mascarados. **Nunca grava a mensagem do lojista.**
- **Rastreio por agente** no `debug`: passos com tipo, duração, tokens, trechos recuperados com score e se foram citados, tool e citação conferida, e as travas que agiram.
- **Health** (`GET /health`, Terminus): responde 200 quando o banco e a base de conhecimento estão no ar, e 503 apontando qual dos dois caiu.

Propostos para produção: métricas de distribuição de rotas e desfechos, taxa de "não encontrado" e de texto de reserva, 503 por provedor, tokens e percentis de duração por agente, com alertas para subida de "não encontrado", de template e de 503.

### Guardrails

- **Máscara** de cartão, CVV, CPF, CNPJ, e-mail, telefone, agência e conta na entrada (antes de LLM, log e debug) e na saída.
- **Recusa em duas camadas**: padrões fixos em código antes do LLM e a rota de recusa do Router.
- **Citar e conferir**: pedido de atendente, argumentos de tool, parte de produto e entidades da busca web só valem com trecho literal da mensagem.
- **Validação da resposta final**: os dados exatos aparecem sem alteração, e nenhum número ou link pode vir de fora das fontes ou da mensagem; se falhar duas vezes, sai o template.
- **Falha honesta**: provedor fora vira 503 com `Retry-After`, nunca chamado nem resposta inventada.

## 11. Resultados dos testes

| Camada | Resultado |
|---|---|
| Unidade e grafo (vitest) | 102 de 102 testes passando |
| e2e com Postgres real | 14 de 14 testes passando |
| Regras de arquitetura (dependency-cruiser) | 0 violações |
| Cobertura da ingestão | 334 de 350 páginas na base, 9 cópias exatas, 7 ausentes na origem, 0 falhas; 37 URLs excluídas pelo filtro |
| Aceite promptfoo | 25 de 25 casos (S1 a S10 e B1 a B15); repetido três vezes seguidas, 75 de 75 |

## 12. Limitações e próximos passos

### Limitações conhecidas

| Limitação | Efeito | Como resolver |
|---|---|---|
| Sem memória de conversa | um "sim" depois da oferta de chamado não abre chamado | guardar o histórico por lojista e passar ao Router |
| A busca web responde com o resumo que o buscador mostra de cada resultado, sem abrir as páginas | se o resumo não traz o dado (a temperatura, por exemplo), a resposta fica vaga ou desatualizada | abrir as primeiras páginas e responder com o texto delas |
| Modelo pequeno (4B), escolhido para rodar local e sem chave | às vezes pede a cidade já escrita, ou lê "$$" como dólar; os erros de rota e de busca caem no lado seguro (pergunta a mais ou "não encontrei") | modelo maior, medido no aceite antes de trocar |
| Taxas por faixa de faturamento montadas por JavaScript no site | o HTML traz um só conjunto de valores; as outras faixas saem como não encontradas | extrator específico para o script da página |

Idiomas suportados: pt e en.

### Próximos passos

Cada item ganha spec própria em `specs/` antes de ser implementado.

- **Agente de escalonamento**, o quarto agente sugerido no enunciado: resume o caso, classifica a prioridade e notifica um operador humano.
- **Atendente por baixa confiança**: quando os trechos recuperados são pouco relevantes ou a resposta cai no texto de reserva, oferecer o atendente junto com a resposta.
- **Operação em produção**: exportar os traces, montar painéis e alertas sobre as métricas da seção 10, e rodar o aceite e a avaliação de recuperação a cada mudança de prompt ou de modelo.
