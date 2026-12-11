# 001 · Plano técnico

## Stack

Node 26 (imagem `node:26.14.0-slim`), NestJS 12.6 em ESM, TypeScript 6.0.3, LangGraph.js 1.7, LangChain.js nas peças oficiais e consolidadas: `@langchain/core` (`tool()`, `ChatPromptTemplate`), `@langchain/openai` 1.8 (`ChatOpenAI` e `OpenAIEmbeddings`, para qualquer provedor compatível com a OpenAI) e `@langchain/textsplitters` 1.0 (`RecursiveCharacterTextSplitter`), Drizzle ORM 0.45 com `pg`, zod 4 (validado pelo `StandardSchemaValidationPipe` do Nest), `nestjs-pino` (log JSON), `@nestjs/terminus` (health), `p-limit` e `p-retry` (crawler), Readability + jsdom, vitest com `unplugin-swc`, supertest, dependency-cruiser. Infra: `pgvector/pgvector:0.8.7-pg18`, `ollama/ollama:0.40.21` (`qwen3:4b-instruct` como `getnet-chat`, `granite-embedding:278m` como `getnet-embed`, 768 dimensões), SearXNG com saída JSON, promptfoo via `npx` no perfil `eval`.

## Arquitetura

### Contextos (DDD) e portas (hexagonal)

| Módulo | Contexto | Portas |
|---|---|---|
| `conversation` | orquestração: Router, Personality, grafo, contrato da resposta | |
| `knowledge-base` | conteúdo público: ingestão, snapshot, busca, Knowledge | `EmbedderPort`, `ChunkSearchPort`, `WebSearchPort` |
| `merchant` | dados do lojista, tools, Support | `MerchantRepository` |
| `escalation` | chamados | `TicketRepository` |
| `health` | técnico: Terminus com indicadores `database` e `knowledge_base` | |
| `shared` | núcleo compartilhado: máscara, verificador de citações, idioma, erros, config, conexão do banco | `ChatModelPort` (usada por Router, Knowledge, Support e Personality) |

Camadas por módulo: `domain` (regras puras, sem Nest, Drizzle nem LangChain), `application` (agentes, casos de uso, portas, grafo), `infrastructure` (Drizzle, provedor LLM, SearXNG, crawler), `interface` (controller, pipe, DTO). Cada módulo Nest liga as próprias portas aos adaptadores com token de DI e exporta pelo `index.ts` só tipos de domínio, portas e casos de uso. O dependency-cruiser proíbe: import de `*/infrastructure/*` de outro módulo, import de outro módulo fora do `index.ts`, biblioteca externa em `domain` e ciclos.

### Grafo

```mermaid
flowchart LR
  IN([mensagem mascarada]) --> R[router]
  R -->|plano| D{próximo passo}
  D -->|knowledge_kb / knowledge_web| K[knowledge]
  D -->|support| S[support]
  D -->|human| H[human]
  D -->|praise / complaint / clarify / refuse| CA[canned: texto pronto por desfecho]
  CA --> P[personality]
  S --> C{plano pede o próximo passo com dado preenchido, ou a tool achou problema?}
  C -->|knowledge_help / knowledge_kb| K2[knowledge_followup]
  C -->|não| P
  K --> P
  K2 --> P
  H --> P
  P --> OUT([resposta validada])
```

Estado: `message` (mascarada), `merchant` (cadastro), `language`, `route`, `plan`, `decidedBy`, `results[]` (`{ agent, outcome, prose, facts[], sources[] }`), `handoff` (`{ topic, reason }`), `ticket`, `steps[]` (debug), `final`. Nenhum nó tem o nome de um campo do estado.

### Router

1. Máscara e regras fixas em código (`unsafe` por padrão de ataque ou `user_id` de outro lojista na mensagem).
2. LLM com `json_schema`: `{ route, plan, quotes: { human_request, getnet_mention, product_part } }` (a rota `unsafe` é a segunda camada de segurança). A citação confere palavras inteiras da mensagem.
3. Código: valida plano contra a lista fechada da rota; confere citações com o verificador; aplica a precedência (REQ-03). `decided_by`: `rule`, `llm` ou `fallback` (saída inválida após refazer). A parte de produto do plano `[support, knowledge_kb]` precisa ser citada e ser só uma parte da mensagem (menos de 80% dela).

### Knowledge (RAG)

- **Ingestão** (perfil `ingest` do compose, que roda `npm run ingest`; fora do caminho da API; grava em `data/`, que o `prepare` lê montada):
  1. **Fontes e filtro**: `data/sources.json` → sitemaps (índice recursivo) → filtro por regras de trecho de URL (homologação, teste, cópia, formulário, sucesso, `santander-`, parceiros, downloads, textos legais). Cada URL excluída vai para o relatório com a regra que a excluiu.
  2. **Download**: `GET` com timeout, concorrência limitada (`p-limit`) e até 3 tentativas (`p-retry`, espera de 1 s e 2 s) em erro de rede, 5xx e 429; 404 e 410 sem nova tentativa; mais uma segunda passada com concorrência menor. Cada falha tem motivo (`http_<status>`, `redirect_offsite`, `not_html`, `network_error`).
  3. **Extração**: remove formulários, rodapé, menu, código e o `<header>` do site (o que tem menu). O `<header>` de banner da página fica, porque guarda o título principal e o subtítulo, como o código "ADQ 4-91" nas páginas de erro. Modais com formulário ou curtos saem; modais informativos, como os cards de preço, ficam. Readability, e o corpo limpo quando o Readability perde linhas e o corpo é bem maior. O banner da página é garantido no início do texto.
  4. **Cópias exatas**: página cuja canônica é outra página da base e cujo texto está todo na canônica entra no relatório como cópia, e o conteúdo fica na canônica. Só a etiqueta canônica não basta.
  5. **Linhas de template**: linha com 26 caracteres ou mais que aparece em 25% ou mais das páginas da mesma fonte (mínimo de 5 páginas) é removida, por exemplo chamadas de venda e blocos de artigos relacionados. Conteúdo compartilhado por poucas páginas, como os passos comuns das páginas de erro, fica. Página que ficaria vazia mantém o texto original.
  6. **Fatiamento**: `RecursiveCharacterTextSplitter` com trechos de até 900 caracteres contando o cabeçalho `Título: ...` e sobreposição de até 120, cortando primeiro em parágrafo, depois em linha e só então em palavra; trecho repetido entre páginas entra uma vez só, mas o primeiro trecho de cada página sempre fica.
  7. **Cobertura**: toda URL esperada precisa estar na base, ser cópia exata ou estar ausente na origem (404, 410, redirecionamento para outro domínio). Qualquer outra ausência faz a ingestão terminar com erro, sem gravar snapshot. Relatório em `data/kb-coverage.json`.
  8. **Embeddings e snapshot**: `OpenAIEmbeddings` no endpoint compatível com a OpenAI, em lotes de 32; `data/kb-snapshot.json.gz` com versão, modelo de embedding e vetor-sonda.
- **Armazenamento**: tabela `kb_chunks` (id, url, title, region, language, content, `tsv` gerado `to_tsvector('simple', unaccent_immutable(content))`, `embedding vector(768)`), índice GIN no `tsv`. O `prepare` carrega o snapshot se a versão mudou.
- **Recuperação**: planejador LLM escreve até 3 consultas em português corrigindo grafia e gíria; o código soma a mensagem original e, numa comparação, uma consulta com todos os produtos citados. Cada consulta faz busca vetorial (cosseno exato) e textual: os termos saem do mesmo analisador do índice (`to_tsvector('simple', …)`), então "4-91" vira `4` e `-91` nos dois lados; E entre termos, completando com OU. RRF k=60; dedupe por corpo; reforço ao trecho que cita todos os produtos da pergunta do lojista; top 6.
- **Geração**: trechos numerados; resposta só com eles, citando `[n]`; resposta parcial vale; `NOT_FOUND` só quando nenhum trecho trata do assunto. Fontes = trechos citados, com `cited_text`.
- **Ajuda (`knowledge_help`)**: mesma recuperação com o `handoff.topic`; código de erro vira busca literal.
- **Desfecho decidido em código**: há resposta com ao menos uma citação válida, então `answered` (mesmo parcial); sem citação válida, `not_found`.
- **Web**: LLM extrai `{ entities[{ type, value, quote }], location { needed }, query }`, com `type` em `place`, `date`, `currency` ou `other`. Entidade sem citação conferida, ou resposta que depende de lugar sem entidade `place` citada na mensagem, rejeitam a busca e geram `clarification` ("Em qual cidade ou região?" é escrito pelo código). O LLM classifica (tipo da entidade, se depende de lugar); a prova do lugar é a citação conferida em código. SearXNG (JSON) top 6; resposta só com os resultados, fontes `web`. Sem resultado citável, `not_found` com pedido de mais detalhes, sem oferta de chamado (chamado e Central de Ajuda são para assuntos da Getnet). A resposta nunca fala dos trechos nem da busca: só responde.

### Support

3 tools definidas com `tool()` do LangChain e passadas por `bindTools`, com as mensagens montadas por `ChatPromptTemplate`; o modelo só propõe a chamada e o Support executa; cada chamada traz `quote` (trecho que justifica). Código: tool conhecida, argumentos por zod, citação conferida, `user_id` injetado. Sem tool válida: `clarification` pedindo o dado. Os `facts` são escritos por um formatador em código (pt e en). Problema detectado (maquininha offline, recusa com código) preenche `handoff` para `knowledge_help`; plano `[support, knowledge_kb]` usa `product_part` citado.

### Personality

Cartão de persona versionado (`persona.ts`, com `PERSONA_VERSION`). Entrada: idioma, desfecho, `prose` e `facts` de cada resultado, pergunta pendente (`missingInfo`) e a mensagem como dado. O LLM devolve `{ opening, body, closing }`: `body` reescreve só o `prose` na voz da marca e no idioma da mensagem; o código remove frase repetida entre as partes (inclusive a que repete um `fact`) e a abertura que só parafraseia uma frase do corpo e monta a resposta como abertura, corpo, `facts` literais e fechamento. Validação em código: todo número e URL do texto escrito pelo LLM existe no `prose` ou na mensagem (valores dos `facts` ficam só com o código) e, havendo pergunta pendente, o fechamento pergunta. Falha: refaz uma vez com o motivo; depois template (`prose` + `facts` + pergunta), sinalizado no `debug` (`fallback_template`). Rotas sem agente (`praise`, `complaint`, `clarify`, `refuse`) usam só a Personality com o desfecho. Recusa decidida por regra usa o template direto, sem chamar o LLM.

## Decisões

| Decisão | Alternativa | Motivo |
|---|---|---|
| Grafo LangGraph explícito com plano | supervisor pronto (agente chama agente) | fluxo auditável, testável com fakes, plano validado em código |
| Ollama local, API compatível com a OpenAI | API paga | roda sem chave; trocar provedor é trocar o adaptador |
| Busca híbrida + RRF | só vetor | nome de produto e código de erro precisam de casamento exato |
| Tools com `tool()` e `bindTools`, executadas pelo Support | agente pronto que executa as tools (`createAgent`) | o modelo só propõe; o código confere a citação, valida os argumentos e injeta o `user_id` antes de executar |
| Corte com `RecursiveCharacterTextSplitter` | fatiador próprio | divisor consolidado e mantido; respeita parágrafo e linha antes de cortar palavra |
| Peças oficiais e consolidadas do LangChain e busca em SQL | retrievers prontos (`EnsembleRetriever`, `MultiQueryRetriever`, `PGVectorStore`) | as peças prontas de busca estão em pacotes legados ou em fase inicial; a busca em SQL fica numa tabela só, com migrations |
| `StandardSchemaValidationPipe` do core com schema zod | pipe próprio por schema | o Nest valida Standard Schema nativamente; o `exceptionFactory` mantém `errors: [{ field, message }]` |
| `nestjs-pino` | `Logger` do Nest com `JSON.stringify` | `trace_id` em toda linha da requisição sem passar o id de mão em mão |
| `@nestjs/terminus` no `/health` | controller próprio | formato padrão de indicadores e 503 automático quando algum cai |
| `p-limit` e `p-retry` no crawler | fila e laço de tentativas próprios | o crawler fica só com a regra: o que refazer e o motivo de cada falha |
| Travas em código com citação conferida | só prompt | modelo pequeno erra rota e inventa argumento; a citação prova |
| Personality com LLM + validação de fatos | template fixo | voz natural sem risco de mudar valor |
| Snapshot versionado da base | crawl no `up` | subida determinística e offline em relação ao site |
| Ingestão com cobertura verificada | contar só trechos | uma página que some em silêncio é uma resposta que o RAG nunca dá; a ingestão prova que cada página entrou ou explica por que não |
| Linhas de template por frequência na fonte | Readability sozinho | chamadas de venda e blocos de artigos relacionados se repetem em boa parte das páginas e competem com o conteúdo na busca |
| Cópia exata só com canônica e texto iguais | confiar na etiqueta canônica | a etiqueta pode estar errada; o texto confirma que nada se perde |
| Um cliente LLM por limite de tokens | `max_tokens` por chamada | o `ChatOpenAI` ignora `max_tokens` passado por chamada |

## Falhas

| Falha | Comportamento |
|---|---|
| LLM fora (conexão, 404, 408, 429, 5xx) | `ProviderUnavailableError` → 503 + `Retry-After` |
| JSON inválido do LLM ou resposta cortada pelo limite de tokens | refaz uma vez com o motivo; depois caminho seguro (`unclear` no Router, template na Personality, nenhuma tool no Support) |
| Memória do Docker | o Ollama gera uma resposta por vez (`OLLAMA_NUM_PARALLEL=1`); as demais esperam na fila, com timeout de 300 s no compose |
| SearXNG fora ou sem resultado | `not_found` pedindo mais detalhes |
| Página que não entra na base | ingestão termina com erro listando as URLs; snapshot não é gravado |
| Base vazia ou banco fora | `/health` 503 `dependency-unavailable` com o indicador que caiu em `checks`; Knowledge `not_found` |
| Corpo inválido | 400 problem+json com `errors: [{ field, message }]` |
| Erro inesperado | 500 problem+json, sem stack |

## Contrato de erro

`{ type, title, status, detail, instance, trace_id }` com `type` em `https://getnet-agents.example/problems/{validation-error|llm-unavailable|dependency-unavailable|internal-error}`. Erro do body-parser (JSON malformado) também recebe `trace_id`, gerado no filtro.

## Observabilidade

Log JSON pelo `nestjs-pino` (`app.useLogger`), nível em `LOG_LEVEL`. O logger de cada requisição carrega o `trace_id` (o mesmo do middleware, do header e do corpo), então toda linha gravada durante a requisição sai com ele. O interceptor grava uma linha por requisição (método, caminho, status, duração, rota, plano, desfecho, `decided_by`, tipos mascarados), sem a mensagem do lojista; o filtro grava uma linha por erro 5xx.

## Testes

| Camada | Ferramenta | Cobre |
|---|---|---|
| Unidade | vitest | máscara (propriedade), citações, idioma, precedência, planos, RRF, dedupe, reforço, entidade sem origem, lugar faltando, plano de trechos com garantia por página, cópias exatas, linhas de template, cobertura, crawler (tentativas por motivo e limite de concorrência), frase repetida, tools, formatador, validação da Personality |
| Grafo | vitest + LLM e portas falsos | rotas, sequência `[support, knowledge_help]` (também promovida pelo dado da tool), pergunta mista, chamado e oferta, lojista sem cadastro, máscara antes do LLM |
| e2e | vitest + supertest + Postgres real | migrations, seed, chamados simultâneos, 400, 503, contrato, `/health` |
| Aceite | promptfoo, modelo real | S1 a S10, B1 a B15; em todos, nenhuma frase repetida |
