/** Regras de arquitetura: módulos só pelo index.ts, domínio puro, sem ciclos. */
module.exports = {
  forbidden: [
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'domain-is-pure',
      comment: 'domain não importa Nest, Drizzle, LangChain, pg nem outras camadas (zod é permitido: schema é regra)',
      severity: 'error',
      from: { path: '/domain/' },
      to: { path: ['node_modules/(@nestjs|drizzle-orm|@langchain|pg)/', '/(infrastructure|application|interface)/'] },
    },
    {
      name: 'module-only-through-index',
      comment: 'um módulo usa outro só pelo index.ts',
      severity: 'error',
      from: { path: '^src/modules/([^/]+)/', pathNot: '\\.spec\\.ts$' },
      to: { path: '^src/modules/([^/]+)/', pathNot: ['^src/modules/$1/', '^src/modules/[^/]+/index\\.ts$'] },
    },
    {
      name: 'no-foreign-infrastructure',
      comment: 'ninguém fora do módulo importa a infraestrutura dele (scripts são composition root)',
      severity: 'error',
      from: { path: '^src/(modules/([^/]+)|shared)/', pathNot: '\\.spec\\.ts$' },
      to: { path: '^src/modules/([^/]+)/infrastructure/', pathNot: '^src/modules/$2/infrastructure/' },
    },
    {
      name: 'index-exports-no-infrastructure',
      severity: 'error',
      from: { path: '^src/modules/[^/]+/index\\.ts$' },
      to: { path: '/infrastructure/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: { extensions: ['.ts', '.js'] },
  },
};
