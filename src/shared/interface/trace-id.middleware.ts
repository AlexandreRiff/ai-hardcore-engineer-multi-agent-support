import { createParamDecorator, Injectable, type ExecutionContext, type NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
/** Tipos mínimos do Express usados aqui (evita depender de @types/express). */
export interface HttpRequest {
  method: string;
  path: string;
}
export interface HttpResponse {
  setHeader(name: string, value: string): void;
  status(code: number): HttpResponse;
  type(contentType: string): HttpResponse;
  send(body: string): void;
}

export type TracedRequest = HttpRequest & { traceId: string; chatMeta?: Record<string, unknown> };

/** Fixa o `trace_id` de cada requisição (o mesmo id do logger da requisição) e o devolve no header `x-trace-id`. */
@Injectable()
export class TraceIdMiddleware implements NestMiddleware {
  use(req: HttpRequest & { id?: unknown }, res: HttpResponse, next: () => void): void {
    const traceId = typeof req.id === 'string' ? req.id : randomUUID();
    (req as TracedRequest).traceId = traceId;
    res.setHeader('x-trace-id', traceId);
    next();
  }
}

export const TraceId = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<TracedRequest>().traceId);
