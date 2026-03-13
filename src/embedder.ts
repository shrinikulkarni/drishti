// src/embedder.ts
// Local embedding generation using @xenova/transformers (no API key needed)
// Uses dynamic import() to avoid ESM/CJS conflict

let pipeline: any = null;
let loadedModel = '';

async function getEmbedder(model: string): Promise<any> {
  if (pipeline && loadedModel === model) return pipeline;
  const { pipeline: createPipeline, env } = await import('@xenova/transformers') as any;
  env.cacheDir = './.model_cache';
  pipeline = await createPipeline('feature-extraction', model, { quantized: true });
  loadedModel = model;
  return pipeline;
}

export async function embedText(text: string, model: string): Promise<number[]> {
  const embedder = await getEmbedder(model);
  const output = await embedder(text, { pooling: 'mean', normalize: true });
  return Array.from(output.data as Float32Array);
}

export async function embedBatch(texts: string[], model: string): Promise<number[][]> {
  const results: number[][] = [];
  for (const text of texts) {
    results.push(await embedText(text, model));
  }
  return results;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) + 1e-8);
}
