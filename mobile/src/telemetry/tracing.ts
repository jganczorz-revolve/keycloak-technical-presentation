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
import { Platform } from "react-native";

// Android emulator routes 10.0.2.2 → host machine's localhost (same pattern as auth/config.ts)
const OTEL_HOST = Platform.OS === "android" ? "10.0.2.2" : "localhost";
const OTLP_ENDPOINT = `http://${OTEL_HOST}:4318/v1/traces`;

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
              name: span.name,
              kind: span.kind,
              startTimeUnixNano: String(hrTimeToNano(span.startTime)),
              endTimeUnixNano: String(hrTimeToNano(span.endTime)),
              status: { code: span.status.code },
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
      .then(() => resultCallback({ code: ExportResultCode.SUCCESS }))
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
provider.register();

export const tracer = trace.getTracer("mobile");
