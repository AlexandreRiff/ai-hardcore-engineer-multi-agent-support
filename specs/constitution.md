# Constituição do projeto

Princípios de engenharia que valem para toda spec deste repositório.

1. **O código decide, o LLM sugere.** Valores, datas, argumentos de tool, rota final, travas de segurança e abertura de chamado são decididos em código. O LLM propõe; o código confere e aplica.
2. **Citar e conferir.** Toda decisão que depende do que o usuário escreveu vem com o trecho copiado da mensagem. Um verificador genérico confere se o trecho está na mensagem. Sem citação que confira, o sistema segue o caminho seguro (oferta ou pergunta), nunca a ação.
3. **Nenhuma entidade sem origem.** Lugar, data, valor ou produto usado numa ação precisa vir de citação da mensagem ou do cadastro do lojista. Entidade sem origem é tratada como inventada: a ação é rejeitada e o sistema pergunta.
4. **Cada agente, uma responsabilidade.** Router decide rota, plano e idioma; Knowledge traz fatos com fontes; Support traz dados do lojista; Personality dá a voz. Nenhum agente chama outro: cooperam pelo estado compartilhado do grafo.
5. **Dados sensíveis nunca saem da borda.** Cartão, CVV, CPF, CNPJ, e-mail, telefone, agência e conta são mascarados antes de qualquer LLM, log ou debug, e de novo na saída. O log por requisição nunca grava a mensagem do lojista.
6. **Arquitetura em camadas e portas.** Contextos delimitados (DDD), camadas `domain → application → infrastructure/interface` (Clean) e portas com adaptadores (hexagonal). Cada módulo liga as próprias portas aos próprios adaptadores e exporta só tipos de domínio, portas e casos de uso. A regra é verificada pelo dependency-cruiser.
7. **Recursos idiomáticos do NestJS.** Validação por Pipe, log por Interceptor, erros por ExceptionFilter (RFC 9457), contexto por Middleware, config por `ConfigModule`, globais por `APP_*`.
8. **Falha honesta.** Provedor de LLM fora vira 503 com `Retry-After`; nunca vira chamado nem resposta inventada. Saída inválida do LLM é refeita uma vez com o motivo e depois cai no caminho seguro.
9. **Roda sem chave de API.** Modelos locais via API compatível com a OpenAI; trocar de provedor é trocar um adaptador.
10. **Testes por camada.** Regra de negócio tem teste de unidade; orquestração tem teste com LLM falso; persistência tem e2e com Postgres real; qualidade de resposta tem aceite com o modelo real.
