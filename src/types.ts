// src/types.ts
// All shared TypeScript types for Drishti

export interface Config {
  // Anthropic key (kept for backwards compatibility — used when provider is 'anthropic')
  apiKey: string;
  // LLM provider settings
  llmProvider: string;
  llmModel: string;
  llmApiKey: string;
  llmBaseURL: string;
  // Document settings
  docsPaths: string[];
  indexPath: string;
  embedModel: string;
  topK: number;
  chunkSize: number;
  chunkOverlap: number;
}

export interface DocumentMetadata {
  filename: string;
  filepath: string;
  filetype: string;
  fileHash: string;
  fileSizeKb: number;
  indexedAt: string;
}

export interface DocumentChunk {
  id: string;
  text: string;
  metadata: DocumentMetadata;
  embedding?: number[];
}

export interface RetrievedChunk {
  chunk: DocumentChunk;
  score: number;
}

export interface QueryResult {
  answer: string;
  sources: SourceInfo[];
  retrievedChunks: RetrievedChunk[];
}

export interface SourceInfo {
  filename: string;
  filepath: string;
  filetype: string;
  score: number;
}

export interface IndexStats {
  indexed: number;
  skipped: number;
  failed: number;
  total: number;
}

export interface IndexedFileInfo {
  name: string;
  filepath: string;
  filetype: string;
  exists: boolean;
  fileHash: string;
}

export interface ConversationMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type SupportedExtension =
  | '.pdf' | '.docx' | '.doc'
  | '.xlsx' | '.xls' | '.csv'
  | '.txt' | '.md'
  | '.png' | '.jpg' | '.jpeg' | '.tiff' | '.bmp';

export const SUPPORTED_EXTENSIONS: Record<SupportedExtension, string> = {
  '.pdf': 'PDF',
  '.docx': 'Word Document',
  '.doc': 'Word Document (legacy)',
  '.xlsx': 'Excel Spreadsheet',
  '.xls': 'Excel Spreadsheet (legacy)',
  '.csv': 'CSV',
  '.txt': 'Plain Text',
  '.md': 'Markdown',
  '.png': 'PNG Image',
  '.jpg': 'JPEG Image',
  '.jpeg': 'JPEG Image',
  '.tiff': 'TIFF Image',
  '.bmp': 'BMP Image',
};

export function isSupportedExtension(ext: string): ext is SupportedExtension {
  return ext in SUPPORTED_EXTENSIONS;
}