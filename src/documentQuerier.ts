// src/documentQuerier.ts
// RAG pipeline: embed query → retrieve docs → stream answer via LLM adapter

import { trace, SpanStatusCode, context, SpanKind } from "@opentelemetry/api";
import { createLLMAdapter, type LLMAdapter, type ChatMessage } from "./llmAdapter.js";
import { embedText } from "./embedder.js";
import type { DocumentIndexer } from "./documentIndexer.js";
import type { Config, QueryResult, SourceInfo, ConversationMessage, RetrievedChunk } from "./types.js";

const tracer = trace.getTracer("drishti", "1.0.0");

// ─── Threshold ────────────────────────────────────────────────────────────────

const LOW_RELEVANCE_THRESHOLD = 0.35;

// ─── System prompt ────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are Drishti, a knowledge assistant that answers questions strictly from a private document knowledge base.

Rules:
- Answer ONLY from the provided document excerpts
- Always cite which document(s) your answer comes from using the filename
- If the excerpts are not relevant enough to answer the question, respond with the exact phrase "INSUFFICIENT_CONTEXT" on its own line, followed by a brief explanation of what kind of document would help
- Do not make up information or use any external knowledge
- For tabular data (Excel/CSV), describe values and patterns accurately
- Be concise but thorough

Response format when you have an answer:
**Answer:** [Your answer here]

**Sources:**
- [filename]: [brief description of relevant content found]

Response format when context is insufficient:
INSUFFICIENT_CONTEXT
[What kind of document or information would be needed to answer this]`;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDocChunks(chunks: RetrievedChunk[]): string {
  if (chunks.length === 0) return "No relevant documents found.";
  return chunks
    .map(
      ({ chunk, score }, i) =>
        `--- Document ${i + 1}: ${chunk.metadata.filename} [relevance: ${score.toFixed(3)}] ---\n${chunk.text}`
    )
    .join("\n\n");
}

function extractDocSources(chunks: RetrievedChunk[]): SourceInfo[] {
  const seen = new Set<string>();
  return chunks
    .filter(({ chunk }) => !seen.has(chunk.metadata.filename) && seen.add(chunk.metadata.filename))
    .map(({ chunk, score }) => ({
      filename: chunk.metadata.filename,
      filepath: chunk.metadata.filepath,
      filetype: chunk.metadata.filetype,
      score: Math.round(score * 1000) / 1000,
    }));
}

function buildNotFoundResponse(query: string, bestScore: number): string {
  return [
    `**Answer:** I couldn't find relevant information about "${query}" in your knowledge base.`,
    ``,
    `**Relevance score of best match:** ${bestScore.toFixed(3)} (threshold: ${LOW_RELEVANCE_THRESHOLD})`,
    ``,
    `**Suggestions:**`,
    `- Add documents related to this topic to your documents folder`,
    `- Run \`/reindex\` after adding new documents`,
    `- Try rephrasing your question using terms that might appear in your documents`,
  ].join("\n");
}

// ─── DocumentQuerier ──────────────────────────────────────────────────────────

export class DocumentQuerier {
  private llm: LLMAdapter;
  private indexer: DocumentIndexer;
  readonly config: Config;
  private history: ConversationMessage[] = [];

  constructor(indexer: DocumentIndexer, config: Config) {
    this.indexer = indexer;
    this.config = config;
    this.llm = createLLMAdapter({
      provider: config.llmProvider,
      model: config.llmModel,
      apiKey: config.llmApiKey,
      baseURL: config.llmBaseURL,
    });
  }

  get llmInfo(): string {
    return `${this.llm.providerName} / ${this.llm.modelName}`;
  }

  async query(
    userQuery: string,
    onToken?: (token: string) => void,
    onStatus?: (status: string) => void
  ): Promise<QueryResult> {

    // ── Root span: wraps the entire RAG pipeline ───────────────────────────────
    return tracer.startActiveSpan(
      "drishti.query",
      {
        kind: SpanKind.SERVER,
        attributes: {
          // OpenInference semantic conventions for Arize
          "openinference.span.kind": "CHAIN",
          "input.value": userQuery,
          "input.mime_type": "text/plain",
          "session.id": "drishti-session",
          "model_id": this.config.llmModel,
        },
      },
      async (rootSpan) => {
        try {
          // ── Step 1: Embed the query ──────────────────────────────────────────
          onStatus?.("Searching knowledge base...");
          const queryEmbedding = await tracer.startActiveSpan(
            "drishti.embed_query",
            {
              attributes: {
                "openinference.span.kind": "EMBEDDING",
                "input.value": userQuery,
                "embedding.model_name": this.config.embedModel,
              },
            },
            async (embedSpan) => {
              try {
                const embedding = await embedText(userQuery, this.config.embedModel);
                embedSpan.setAttribute("embedding.vector.length", embedding.length);
                embedSpan.setStatus({ code: SpanStatusCode.OK });
                return embedding;
              } catch (err) {
                embedSpan.recordException(err as Error);
                embedSpan.setStatus({ code: SpanStatusCode.ERROR });
                throw err;
              } finally {
                embedSpan.end();
              }
            }
          );

          // ── Step 2: Retrieve relevant chunks ────────────────────────────────
          const retrieved = await tracer.startActiveSpan(
            "drishti.retrieve",
            {
              attributes: {
                "openinference.span.kind": "RETRIEVER",
                "input.value": userQuery,
                "retrieval.top_k": this.config.topK,
              },
            },
            async (retrieveSpan) => {
              try {
                const chunks = await this.indexer.retrieve(queryEmbedding, this.config.topK);
                retrieveSpan.setAttribute("retrieval.result_count", chunks.length);
                retrieveSpan.setAttribute(
                  "retrieval.best_score",
                  chunks[0]?.score ?? 0
                );
                // Log each retrieved document as a span attribute
                chunks.forEach(({ chunk, score }, i) => {
                  retrieveSpan.setAttribute(`retrieval.document.${i}.filename`, chunk.metadata.filename);
                  retrieveSpan.setAttribute(`retrieval.document.${i}.score`, score);
                  retrieveSpan.setAttribute(`retrieval.document.${i}.text_length`, chunk.text.length);
                });
                retrieveSpan.setStatus({ code: SpanStatusCode.OK });
                return chunks;
              } catch (err) {
                retrieveSpan.recordException(err as Error);
                retrieveSpan.setStatus({ code: SpanStatusCode.ERROR });
                throw err;
              } finally {
                retrieveSpan.end();
              }
            }
          );

          const bestScore = retrieved[0]?.score ?? 0;
          const docSources = extractDocSources(retrieved);

          rootSpan.setAttribute("retrieval.best_score", bestScore);
          rootSpan.setAttribute("retrieval.result_count", retrieved.length);

          // ── Step 3: Low relevance — skip LLM ────────────────────────────────
          if (bestScore < LOW_RELEVANCE_THRESHOLD) {
            const answer = buildNotFoundResponse(userQuery, bestScore);
            for (const char of answer) {
              onToken?.(char);
              await new Promise((r) => setTimeout(r, 2));
            }
            rootSpan.setAttribute("output.value", answer);
            rootSpan.setAttribute("retrieval.insufficient", true);
            rootSpan.setStatus({ code: SpanStatusCode.OK });
            return { answer, sources: [], retrievedChunks: retrieved };
          }

          // ── Step 4: LLM call ─────────────────────────────────────────────────
          const context = formatDocChunks(retrieved);
          const userMessage = `Question: ${userQuery}\n\nDocument excerpts:\n${context}\n\nAnswer based only on the above excerpts.`;

          const messages: ChatMessage[] = [
            ...this.history.map((m) => ({ role: m.role, content: m.content })),
            { role: "user", content: userMessage },
          ];

          onStatus?.(`Generating answer via ${this.llm.providerName}...`);

          const answer = await tracer.startActiveSpan(
            "drishti.llm_call",
            {
              kind: SpanKind.CLIENT,
              attributes: {
                "openinference.span.kind": "LLM",
                "llm.provider": this.llm.providerName,
                "llm.model_name": this.llm.modelName,
                "llm.system": SYSTEM_PROMPT,
                "input.value": userMessage,
                "input.mime_type": "text/plain",
                "llm.input_messages.0.role": "system",
                "llm.input_messages.0.content": SYSTEM_PROMPT,
                "llm.input_messages.1.role": "user",
                "llm.input_messages.1.content": userMessage,
                "llm.conversation_history_length": this.history.length,
              },
            },
            async (llmSpan) => {
              try {
                const response = await this.llm.streamChat(
                  messages,
                  SYSTEM_PROMPT,
                  onToken ?? (() => {})
                );
                llmSpan.setAttribute("output.value", response);
                llmSpan.setAttribute("output.mime_type", "text/plain");
                llmSpan.setAttribute("llm.output_messages.0.role", "assistant");
                llmSpan.setAttribute("llm.output_messages.0.content", response);
                llmSpan.setAttribute("llm.response.length", response.length);
                llmSpan.setStatus({ code: SpanStatusCode.OK });
                return response;
              } catch (err) {
                llmSpan.recordException(err as Error);
                llmSpan.setStatus({ code: SpanStatusCode.ERROR });
                throw err;
              } finally {
                llmSpan.end();
              }
            }
          );

          // ── Step 5: Handle INSUFFICIENT_CONTEXT ─────────────────────────────
          if (answer.includes("INSUFFICIENT_CONTEXT")) {
            const clarification = answer.replace("INSUFFICIENT_CONTEXT", "").trim();
            const notFound = buildNotFoundResponse(userQuery, bestScore);
            const finalAnswer = `${notFound}\n\n**Note:** ${clarification}`;
            rootSpan.setAttribute("output.value", finalAnswer);
            rootSpan.setAttribute("retrieval.insufficient", true);
            rootSpan.setStatus({ code: SpanStatusCode.OK });
            return { answer: finalAnswer, sources: [], retrievedChunks: retrieved };
          }

          // ── Step 6: Update history & return ─────────────────────────────────
          this.history.push({ role: "user", content: userMessage });
          this.history.push({ role: "assistant", content: answer });

          rootSpan.setAttribute("output.value", answer);
          rootSpan.setAttribute("output.mime_type", "text/plain");
          rootSpan.setAttribute("sources.count", docSources.length);
          rootSpan.setAttribute(
            "sources.filenames",
            docSources.map((s) => s.filename).join(", ")
          );
          rootSpan.setStatus({ code: SpanStatusCode.OK });

          return { answer, sources: docSources, retrievedChunks: retrieved };

        } catch (err) {
          rootSpan.recordException(err as Error);
          rootSpan.setStatus({ code: SpanStatusCode.ERROR, message: (err as Error).message });
          throw err;
        } finally {
          rootSpan.end();
        }
      }
    );
  }

  clearHistory(): void {
    this.history = [];
  }

  get historyLength(): number {
    return this.history.length / 2;
  }
}