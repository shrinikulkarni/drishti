// src/observability/arize.ts

import { diag, DiagConsoleLogger, DiagLogLevel } from "@opentelemetry/api";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import {
  BatchSpanProcessor,
  ConsoleSpanExporter,
} from "@opentelemetry/sdk-trace-base";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";

let tracingInitialized = false;
let provider: NodeTracerProvider;

export function initArizeTracing(): void {
  if (tracingInitialized) return;
  tracingInitialized = true;

  try {
    const spaceId = process.env.ARIZE_SPACE_ID?.trim();
    const apiKey = process.env.ARIZE_API_KEY?.trim();
    const projectName =
      process.env.ARIZE_PROJECT_NAME?.trim() || "drishti-chatbot";

    if (!spaceId || !apiKey) {
      console.warn(
        "⚠️  Arize tracing disabled: missing ARIZE_SPACE_ID or ARIZE_API_KEY"
      );
      return;
    }

    diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.DEBUG);

    const exporter = new OTLPTraceExporter({
      url: "https://otlp.arize.com/v1/traces",
      headers: {
        "space_id": spaceId,
        "api_key": apiKey,
      },
    });

    const spanProcessors: BatchSpanProcessor[] = [
      new BatchSpanProcessor(exporter, {
        scheduledDelayMillis: 1000,
        exportTimeoutMillis: 15000,
        maxExportBatchSize: 10,
      }),
    ];

    if (process.env.OTEL_DEBUG_CONSOLE === "true") {
      spanProcessors.push(new BatchSpanProcessor(new ConsoleSpanExporter()));
    }

    provider = new NodeTracerProvider({
      resource: resourceFromAttributes({
        "service.name": "drishti",
        "deployment.environment": process.env.NODE_ENV || "development",
        model_id: projectName,
        model_version: process.env.APP_VERSION || "dev",
      }),
      spanProcessors,
    });

    provider.register();

    console.log("✅ Arize tracing initialized (HTTP)");
    console.log("   Project :", projectName);
    console.log("   Endpoint: https://otlp.arize.com/v1/traces");
    console.log("   Space ID:", spaceId.slice(0, 6) + "****");

  } catch (err) {
    console.warn("⚠️  Arize tracing failed, continuing without it:", err);
  }
}

export async function flushTraces(): Promise<void> {
  if (!provider) return;
  try {
    await provider.forceFlush();
    console.log("✅ Traces flushed");
  } catch (err) {
    console.warn("⚠️  Trace flush warning:", err);
  }
}