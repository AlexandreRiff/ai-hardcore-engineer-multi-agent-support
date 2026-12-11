import { BadRequestException, StandardSchemaValidationPipe, type StandardSchemaValidationPipeOptions } from '@nestjs/common';

type Issues = Parameters<NonNullable<StandardSchemaValidationPipeOptions['exceptionFactory']>>[0];

/** Converte os issues do Standard Schema em `errors: [{ field, message }]`, que o filtro devolve no problem+json. */
export function toValidationError(issues: Issues): BadRequestException {
  return new BadRequestException({
    errors: issues.map((issue) => ({
      field: (issue.path ?? []).map((seg) => String(typeof seg === 'object' ? seg.key : seg)).join('.'),
      message: issue.message,
    })),
  });
}

/** Pipe global do core: valida qualquer parâmetro declarado com `@Body({ schema })`. */
export const validationPipe = new StandardSchemaValidationPipe({ exceptionFactory: toValidationError });
