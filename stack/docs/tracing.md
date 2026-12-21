# Tracing: one page through every hop

One page is many calls: the app, the gateway, the screen service, the gateway again (the screen's own query), the teams' subgraphs, their services. A **trace** says which was slow.

Open Jaeger at <http://127.0.0.1:16686>, choose the service `gateway`, and press Find Traces. The gateway answers every call with `x-trace-id`.

- One header carries it: W3C `traceparent`. Each hop makes a child span and passes a new one on.
- The gateway, screen service and subgraphs send spans (OpenTelemetry); the Java vehicles service uses Micrometer's OpenTelemetry bridge.
- A team's Node service is on its private network and cannot reach Jaeger. Its part shows as the client span in its subgraph, and its log lines carry the same trace id.
- Logs are one JSON line a call, with `traceId`.
- The apps start no trace of their own.

## On AWS

Use an OpenTelemetry collector (the AWS Distro) next to each service, send traces to X-Ray and logs to CloudWatch, sample about 10 percent and keep every slow or failed trace. Never put a token, a form value or a license number on a span.

To send elsewhere, set `OTEL_EXPORTER_OTLP_ENDPOINT`.
