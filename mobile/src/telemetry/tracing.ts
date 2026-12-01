import {
  BasicTracerProvider,
  SimpleSpanProcessor,
  type ReadableSpan,
  type SpanExporter,
} from "@opentelemetry/sdk-trace-base";
import { ExportResultCode, type ExportResult } from "@opentelemetry/core";
import { Resource } from "@opentelemetry/resources";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";
import { trace } from "@opentelemetry/api";

// The emulator reaches the host's Jaeger through `adb reverse tcp:4318 tcp:4318`
// (same approach as auth/config.ts), so plain localhost works.
const OTLP_ENDPOINT = "http://localhost:4318/v1/traces";

// Minimal OTLP/HTTP JSON exporter using React Native's native fetch.
// @opentelemetry/exporter-trace-otlp-http can't be used directly — Metro
// resolves its browser entry point which depends on XMLHttpRequest/browser APIs
// not available in React Native.
class RNOtlpExporter implements SpanExporter {
  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    const resourceSpans = [
      {
        resource: {
          attributes: Object.entries(spans[0]?.resource?.attributes ?? {}).map(
            ([key, value]) => ({ key, value: { stringValue: String(value) } })
          ),
        },
        scopeSpans: [
          {
            scope: { name: "mobile" },
            spans: spans.map((span) => ({
              traceId: span.spanContext().traceId,
              spanId: span.spanContext().spanId,
              parentSpanId: span.parentSpanId,
              name: span.name,
              // OTLP's SpanKind enum reserves 0 for UNSPECIFIED, so the API's
              // INTERNAL (0) is 1 on the wire; sending span.kind as-is drops it.
              kind: span.kind + 1,
              startTimeUnixNano: String(hrTimeToNano(span.startTime)),
              endTimeUnixNano: String(hrTimeToNano(span.endTime)),
              status: { code: span.status.code, message: span.status.message },
              attributes: Object.entries(span.attributes).map(([key, value]) => ({
                key,
                value: { stringValue: String(value) },
              })),
            })),
          },
        ],
      },
    ];

    fetch(OTLP_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resourceSpans }),
    })
      .then((res) =>
        resultCallback({ code: res.ok ? ExportResultCode.SUCCESS : ExportResultCode.FAILED })
      )
      .catch(() => resultCallback({ code: ExportResultCode.FAILED }));
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}

// HrTime [seconds, nanoseconds] → nanoseconds as a number
function hrTimeToNano([sec, nano]: [number, number]): number {
  return sec * 1e9 + nano;
}

const provider = new BasicTracerProvider({
  resource: new Resource({
    [ATTR_SERVICE_NAME]: "mobile",
  }),
});

provider.addSpanProcessor(new SimpleSpanProcessor(new RNOtlpExporter()));
// Fast Refresh re-runs this module, but the OTel API refuses a second global
// registration, so spans would keep going through the previous exporter.
// Drop the old global first (a no-op on a cold start).
trace.disable();
provider.register();

export const tracer = trace.getTracer("mobile");
