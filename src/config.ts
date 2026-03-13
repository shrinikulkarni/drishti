// src/config.ts
// Loads and validates configuration from .env

import * as dotenv from 'dotenv';
import * as path from 'path';
import * as fs from 'fs';
import type { Config } from './types.js';

dotenv.config();

export function loadConfig(): Config {
  const rawPaths = process.env.DOCS_PATH ?? './my_documents';
  const docsPaths = rawPaths.split(';').map((p) => p.trim()).filter(Boolean);

  const llmProvider  = process.env.LLM_PROVIDER  ?? 'anthropic';
  const llmModel     = process.env.LLM_MODEL
                    ?? process.env.CLAUDE_MODEL
                    ?? 'claude-sonnet-4-20250514';
  const llmApiKey    = process.env.LLM_API_KEY
                    ?? process.env.ANTHROPIC_API_KEY
                    ?? '';
  const llmBaseURL   = process.env.LLM_BASE_URL   ?? '';

  return {
    apiKey:       llmApiKey,
    llmProvider,
    llmModel,
    llmApiKey,
    llmBaseURL,
    docsPaths,
    indexPath:    process.env.INDEX_PATH    ?? './drishti_index',
    embedModel:   process.env.EMBED_MODEL   ?? 'Xenova/all-MiniLM-L6-v2',
    topK:         parseInt(process.env.TOP_K          ?? '5',   10),
    chunkSize:    parseInt(process.env.CHUNK_SIZE     ?? '512', 10),
    chunkOverlap: parseInt(process.env.CHUNK_OVERLAP  ?? '50',  10),
  };
}

export interface ConfigError {
  field: string;
  message: string;
}

export function validateConfig(config: Config): ConfigError[] {
  const errors: ConfigError[] = [];

  if (config.llmProvider !== 'ollama' && (!config.llmApiKey || config.llmApiKey === 'your_api_key_here')) {
    errors.push({
      field: 'LLM_API_KEY',
      message: `No API key set for provider "${config.llmProvider}". Set LLM_API_KEY in .env`,
    });
  }

  const missing = config.docsPaths.map((p) => path.resolve(p)).filter((p) => !fs.existsSync(p));
  for (const p of missing) {
    errors.push({ field: 'DOCS_PATH', message: `Folder not found: ${p}` });
  }

  if (config.docsPaths.length === 0) {
    errors.push({
      field: 'DOCS_PATH',
      message: 'No paths configured. Set DOCS_PATH in .env (separate multiple paths with ;)',
    });
  }

  return errors;
}