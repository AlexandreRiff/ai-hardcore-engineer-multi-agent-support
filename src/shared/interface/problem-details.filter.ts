import { ArgumentsHost, Catch, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import { ProviderUnavailableError } from '../domain/errors.js';
import type { HttpResponse, TracedRequest } from './trace-id.middleware.js';

const TYPE_BASE = 'https://getnet-agents.example/problems';

interface Problem {
  type: string;
  title: string;
  status: number;
  detail: string;
}

/** Tabela "erro → status + type" do RFC 9457. Nunca expõe stack trace. */
function toProblem(err: unknown): Problem & { retryAfter?: number } {
  if (err instanceof ProviderUnavailableError) {
    return {
      type: `${TYPE_BASE}/${err.provider === 'llm' ? 'llm-unavailable' : 'dependency-unavailable'}`,
      title: err.provider === 'llm' ? 'LLM provider unavailable' : 'Dependency unavailable',
      status: 503,
      detail: 'A required service is unavailable right now. Try again shortly.',
      retryAfter: 30,
    };
  }
  if (err instanceof HttpException) {
    const status = err.getStatus();
    if (status === HttpStatus.BAD_REQUEST) {
      return { type: `${TYPE_BASE}/validation-error`, title: 'Invalid request', status, detail: 'The request body is invalid.' };
    }
    if (status === HttpStatus.SERVICE_UNAVAILABLE) {
      return { type: `${TYPE_BASE}/dependency-unavailable`, title: 'Dependency unavailable', status, detail: 'A required service is unavailable right now. Try again shortly.', retryAfter: 30 };
    }
    if (status === HttpStatus.NOT_FOUND) {
      return { type: 'about:blank', title: 'Not Found', status, detail: 'Resource not found.' };
    }
    return { type: 'about:blank', title: err.message, status, detail: err.message };
  }
  return { type: `${TYPE_BASE}/internal-error`, title: 'Internal error', status: 500, detail: 'Unexpected error.' };
}

@Catch()
export class ProblemDetailsFilter extends BaseExceptionFilter {
  private readonly logger = new Logger('errors');

  override catch(err: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<TracedRequest>();
    const res = ctx.getResponse<HttpResponse>();
    const { retryAfter, ...problem } = toProblem(err);
    // JSON malformado falha no body-parser, antes do middleware: gera o trace_id aqui.
    if (!req.traceId) {
      req.traceId = randomUUID();
      res.setHeader('x-trace-id', req.traceId);
    }
    if (problem.status >= 500) {
      this.logger.error({ event: 'error', type: problem.type, error: (err as Error)?.name, reason: (err as Error)?.message?.slice(0, 300) });
    }
    const body: Record<string, unknown> = { ...problem, instance: req.path, trace_id: req.traceId };
    if (err instanceof HttpException) {
      const resp = err.getResponse() as { errors?: unknown; details?: unknown };
      if (problem.status === 400 && resp?.errors) body.errors = resp.errors;
      // Resultado do Terminus: qual indicador do /health está down.
      if (problem.status === 503 && resp?.details) body.checks = resp.details;
    }
    if (retryAfter) res.setHeader('Retry-After', String(retryAfter));
    res.status(problem.status).type('application/problem+json').send(JSON.stringify(body));
  }
}
