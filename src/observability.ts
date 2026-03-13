// src/observability/arize.ts

import { diag, DiagConsoleLogger, DiagLogLevel } from "@opentelemetry/api";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import {
  BatchSpanProcessor,
  ConsoleSpanExporter,
} from "@opentelemetry/sdk-trace-base";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { Metadata } from "@grpc/grpc-js";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-grpc";

let tracingInitialized = false;

export function initArizeTracing(): void {
  if (tracingInitialized) return;
  tracingInitialized = true;

  const spaceId = process.env.ARIZE_SPACE_ID?.trim();
  const apiKey = process.env.ARIZE_API_KEY?.trim();
  const endpoint = process.env.ARIZE_OTLP_ENDPOINT?.trim() || "https://otlp.arize.com/v1";
  const projectName = process.env.ARIZE_PROJECT_NAME?.trim() || "drishti-chatbot";
  const appVersion = process.env.APP_VERSION?.trim() || "dev";
  const environment = process.env.NODE_ENV?.trim() || "development";

  if (!spaceId || !apiKey) {
    console.warn("Arize tracing skipped: missing ARIZE_SPACE_ID or ARIZE_API_KEY");
    return;
  }

  diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.INFO);

  const metadata = new Metadata();
  metadata.set("space_id", spaceId);
  metadata.set("api_key", apiKey);

  const otlpExporter = new OTLPTraceExporter({
    url: endpoint,
    metadata,
  });

  const spanProcessors = [
    new BatchSpanProcessor(otlpExporter),
  ];

  if (process.env.OTEL_DEBUG_CONSOLE === "true") {
    spanProcessors.push(
      new BatchSpanProcessor(new ConsoleSpanExporter())
    );
  }

  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      "service.name": "drishti",
      "deployment.environment": environment,
      "model_id": projectName,
      "model_version": appVersion,
    }),
    spanProcessors,
  });

  provider.register();

  console.log("Arize tracing initialized");
  console.log("Arize project:", projectName);
  console.log("Arize endpoint:", endpoint);
}