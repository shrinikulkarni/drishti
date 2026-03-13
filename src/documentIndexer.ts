// src/documentIndexer.ts
// Scans documents folder, chunks text, embeds, and stores in local JSON vector store

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { parseFile } from './parsers.js';
import { embedBatch, cosineSimilarity } from './embedder.js';
import {
  SUPPORTED_EXTENSIONS,
  isSupportedExtension,
  type Config,
  type IndexStats,
  type IndexedFileInfo,
  type DocumentChunk,
  type RetrievedChunk,
  type DocumentMetadata,
} from './types.js';

const HASH_STORE_FILE = 'indexed_hashes.json';
const EMBEDDINGS_FILE = 'embeddings.json';

// ─── File helpers ─────────────────────────────────────────────────────────────

function getFileHash(filepath: string): string {
  const hash = crypto.createHash('md5');
  hash.update(fs.readFileSync(filepath));
  return hash.digest('hex');
}

function scanDirectory(docsPath: string): string[] {
  const results: string[] = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      // Skip Word/Excel temp lock files
      if (entry.name.startsWith('~$')) continue;
      // Skip hidden files and folders
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (isSupportedExtension(path.extname(entry.name).toLowerCase())) {
        results.push(full);
      }
    }
  }
  walk(docsPath);
  return results.sort();
}

function chunkText(text: string, chunkSize: number, overlap: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const chunks: string[] = [];
  let i = 0;
  while (i < words.length) {
    const chunk = words.slice(i, i + chunkSize).join(' ').trim();
    if (chunk) chunks.push(chunk);
    i += chunkSize - overlap;
  }
  return chunks;
}

// ─── DocumentIndexer ──────────────────────────────────────────────────────────

export class DocumentIndexer {
  private config: Config;
  private hashStorePath: string;
  private embeddingsPath: string;

  constructor(config: Config) {
    this.config = config;
    fs.mkdirSync(config.indexPath, { recursive: true });
    this.hashStorePath = path.join(config.indexPath, HASH_STORE_FILE);
    this.embeddingsPath = path.join(config.indexPath, EMBEDDINGS_FILE);
  }

  private loadHashes(): Record<string, string> {
    return fs.existsSync(this.hashStorePath)
      ? JSON.parse(fs.readFileSync(this.hashStorePath, 'utf-8'))
      : {};
  }

  private saveHashes(hashes: Record<string, string>): void {
    fs.writeFileSync(this.hashStorePath, JSON.stringify(hashes, null, 2));
  }

  private loadEmbeddings(): DocumentChunk[] {
    return fs.existsSync(this.embeddingsPath)
      ? JSON.parse(fs.readFileSync(this.embeddingsPath, 'utf-8'))
      : [];
  }

  private saveEmbeddings(chunks: DocumentChunk[]): void {
    fs.writeFileSync(this.embeddingsPath, JSON.stringify(chunks));
  }

  async indexDocuments(
    forceReindex = false,
    onProgress?: (filename: string, current: number, total: number) => void
  ): Promise<IndexStats> {
    // Collect files from all configured paths
    const allFiles: string[] = [];
    for (const docsPath of this.config.docsPaths) {
      const resolved = path.resolve(docsPath);
      if (!fs.existsSync(resolved)) {
        console.warn(`  Warning: path not found, skipping: ${resolved}`);
        continue;
      }
      allFiles.push(...scanDirectory(resolved));
    }

    // Deduplicate in case of overlapping paths
    const files = [...new Set(allFiles)].sort();
    if (files.length === 0) return { indexed: 0, skipped: 0, failed: 0, total: 0 };

    const knownHashes = forceReindex ? {} : this.loadHashes();
    const newHashes = { ...knownHashes };
    const existingChunks = forceReindex ? [] : this.loadEmbeddings();
    const newChunks: DocumentChunk[] = [...existingChunks];
    const stats: IndexStats = { indexed: 0, skipped: 0, failed: 0, total: files.length };

    for (let i = 0; i < files.length; i++) {
      const filepath = files[i];
      const filename = path.basename(filepath);
      const currentHash = getFileHash(filepath);

      if (!forceReindex && knownHashes[filepath] === currentHash) {
        stats.skipped++;
        onProgress?.(filename, i + 1, files.length);
        continue;
      }

      onProgress?.(filename, i + 1, files.length);

      try {
        // Parse with a 30-second timeout so no file can hang forever
        const text = await Promise.race([
          parseFile(filepath),
          new Promise<null>((_, reject) =>
            setTimeout(() => reject(new Error('Parse timeout after 30s')), 30_000)
          ),
        ]);
        if (!text?.trim()) { stats.failed++; continue; }

        // Remove old chunks for this file
        const filtered = newChunks.filter((c) => c.metadata.filepath !== filepath);
        newChunks.length = 0;
        newChunks.push(...filtered);

        const rawChunks = chunkText(text, this.config.chunkSize, this.config.chunkOverlap);
        const ext = path.extname(filepath).toLowerCase();
        const metadata: DocumentMetadata = {
          filename,
          filepath,
          filetype: isSupportedExtension(ext) ? SUPPORTED_EXTENSIONS[ext] : 'Unknown',
          fileHash: currentHash,
          fileSizeKb: Math.round(fs.statSync(filepath).size / 1024),
          indexedAt: new Date().toISOString(),
        };

        const embeddings = await embedBatch(rawChunks, this.config.embedModel);
        for (let j = 0; j < rawChunks.length; j++) {
          newChunks.push({ id: crypto.randomUUID(), text: rawChunks[j], metadata, embedding: embeddings[j] });
        }

        newHashes[filepath] = currentHash;
        stats.indexed++;
      } catch (err) {
        console.error(`Failed to index ${filename}:`, err);
        stats.failed++;
      }
    }

    this.saveEmbeddings(newChunks);
    this.saveHashes(newHashes);
    return stats;
  }

  async retrieve(queryEmbedding: number[], topK: number): Promise<RetrievedChunk[]> {
    const chunks = this.loadEmbeddings();
    if (chunks.length === 0) return [];
    return chunks
      .filter((c) => c.embedding && c.embedding.length > 0)
      .map((chunk) => ({ chunk, score: cosineSimilarity(queryEmbedding, chunk.embedding!) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  listIndexedFiles(): IndexedFileInfo[] {
    return Object.entries(this.loadHashes()).map(([filepath, fileHash]) => ({
      name: path.basename(filepath),
      filepath,
      filetype: isSupportedExtension(path.extname(filepath).toLowerCase())
        ? SUPPORTED_EXTENSIONS[path.extname(filepath).toLowerCase() as SupportedExtension]
        : 'Unknown',
      exists: fs.existsSync(filepath),
      fileHash,
    }));
  }

  chunkCount(): number {
    return this.loadEmbeddings().length;
  }
}

// Re-export SupportedExtension so it can be used in listIndexedFiles return type
import type { SupportedExtension } from './types.js';