import { ROOT_CONTEXT, SpanKind, SpanStatusCode, propagation, trace, type Span } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BasicTracerProvider, BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import type { NextFunction, Request, Response } from 'express';

/**
 * Tracing with OpenTelemetry, written so a call carries one trace from the first hop to the last.
 *
 * - Every hop reads the W3C `traceparent` header, makes a span that is a child of it, and passes a new one on.
 * - Spans are sent to a collector when OTEL_EXPORTER_OTLP_ENDPOINT is set (Jaeger here, an AWS Distro for
 *   OpenTelemetry collector in production). Without it nothing is sent, but the ids still flow, so a log line
 *   always carries the trace id.
 * - The context is passed by hand (a string on the request) rather than through async hooks, so it works the same
 *   in Express, Apollo and the gateway, and there is no magic to debug.
 */
let started = false;

export function startTracing(serviceName: string): void {
  if (started) return;
  started = true;
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  const provider = new BasicTracerProvider({
    resource: resourceFromAttributes({ 'service.name': serviceName }),
    spanProcessors: endpoint ? [new BatchSpanProcessor(new OTLPTraceExporter({ url: `${endpoint.replace(/\/$/, '')}/v1/traces` }), { scheduledDelayMillis: 1000 })] : [],
  });
  trace.setGlobalTracerProvider(provider);
}

const tracer = () => trace.getTracer('garage');

export interface Traced {
  span: Span;
  traceId: string;
  /** What to pass on: the W3C header value for the next hop. */
  traceparent: string;
  end(error?: unknown, attributes?: Record<string, string | number | boolean>): void;
}

const wrap = (span: Span): Traced => {
  const { traceId, spanId, traceFlags } = span.spanContext();
  return {
    span, traceId, traceparent: `00-${traceId}-${spanId}-0${(traceFlags & 1).toString(16)}`,
    end(error, attributes) {
      if (attributes) span.setAttributes(attributes);
      if (error) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: error instanceof Error ? error.message : String(error) });
      }
      span.end();
    },
  };
};

/** A span for a call that came in. `traceparent` is the caller's header, if it sent one. */
export function startServerSpan(name: string, traceparent: string | undefined, attributes: Record<string, string | number | boolean> = {}): Traced {
  const parent = traceparent ? propagation.extract(ROOT_CONTEXT, { traceparent }) : ROOT_CONTEXT;
  return wrap(tracer().startSpan(name, { kind: SpanKind.SERVER, attributes }, parent));
}

/** A span for a call going out, as a child of `parent` (the traceparent of whoever is calling). */
export function startClientSpan(name: string, parent: string | undefined, attributes: Record<string, string | number | boolean> = {}): Traced {
  const context = parent ? propagation.extract(ROOT_CONTEXT, { traceparent: parent }) : ROOT_CONTEXT;
  return wrap(tracer().startSpan(name, { kind: SpanKind.CLIENT, attributes }, context));
}

declare module 'express-serve-static-core' {
  interface Request { trace?: Traced }
}

/** Express: a server span for each call, the trace id on the response and in the request for the logs. Health checks are not traced. */
export function tracingMiddleware(serviceName: string, options: { log?: boolean } = {}) {
  startTracing(serviceName);
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/health' || req.path === '/ready') return next();
    const traced = startServerSpan(`${req.method} ${req.route?.path ?? req.path}`, req.header('traceparent'), { 'http.method': req.method, 'http.target': req.path });
    req.trace = traced;
    res.setHeader('x-trace-id', traced.traceId);
    const started = Date.now();
    res.on('finish', () => {
      traced.end(res.statusCode >= 500 ? new Error(`HTTP ${res.statusCode}`) : undefined, { 'http.status_code': res.statusCode });
      // A service has no logger of its own: one line a call, with the trace id, is how its part of a trace is found.
      if (options.log) console.log(JSON.stringify({ level: 'info', service: serviceName, message: 'request', method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - started, traceId: traced.traceId }));
    });
    next();
  };
}
