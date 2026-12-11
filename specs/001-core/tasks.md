# 001 · Tasks

| Task | Trabalho | REQ |
|---|---|---|
| TK-01 | Projeto: package, tsconfig ESM, vitest com SWC, dependency-cruiser, config com zod | REQ-21, REQ-23 |
| TK-02 | Schema Drizzle por módulo (`kb_chunks`, `merchants`, `sales`, `terminals`, `declines`, `tickets`) e migrations nomeadas | REQ-06, REQ-13, REQ-22 |
| TK-03 | `shared`: máscara (cartão, CVV, CPF, CNPJ, e-mail, telefone, agência, conta, Luhn), verificador de citações, idioma, erros de domínio | REQ-15, REQ-19 |
| TK-04 | Porta `ChatModelPort` e adaptador OpenAI-compatível: saída estruturada com refação, tools, erro de provedor | REQ-05, REQ-18 |
| TK-05 | Router: prompt, schema, regras fixas, precedência, lista fechada de planos | REQ-02, REQ-03 |
| TK-06 | Knowledge: planejador de consultas, busca híbrida com RRF, dedupe e reforço, geração com citações, ajuda, web com entidade de origem | REQ-07, REQ-08, REQ-09 |
| TK-07 | Personality: cartão de persona, composição, validação de fatos, template de reserva | REQ-14 |
| TK-08 | Grafo LangGraph: estado, nós, arestas condicionais por plano e `handoff`, debug por passo | REQ-01, REQ-04 |
| TK-09 | Ingestão: sources, sitemaps, exclusão registrada, extração com banner, linhas de template, cópias exatas, fatiamento com garantia por página, cobertura, embeddings, snapshot versionado, carga no `prepare` | REQ-06 |
| TK-10 | `merchant`: seed relativo ao dia, repositório, 3 tools, validação, formatador de `facts`, Support, lojista sem cadastro | REQ-10, REQ-11, REQ-12, REQ-22 |
| TK-11 | `escalation`: repositório de chamados com índice único parcial e protocolo | REQ-13 |
| TK-12 | `interface`: `POST /chat` com `StandardSchemaValidationPipe` global, log JSON com `nestjs-pino`, middleware de `trace_id`, interceptor de log, filtro RFC 9457, `GET /health` com Terminus | REQ-16, REQ-17, REQ-18, REQ-20 |
| TK-13 | Docker: Dockerfile, compose com perfis `test` e `eval`, Modelfiles, SearXNG | REQ-21 |
| TK-14 | Testes por camada, promptfoo com S1 a S10 e B1 a B15, README | REQ-23 |
