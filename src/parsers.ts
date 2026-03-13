// src/parsers.ts
// File-type specific text extractors: PDF, Word, Excel, CSV, Text, Image OCR

import * as fs from 'fs';
import * as path from 'path';

export async function parsePdf(filepath: string): Promise<string> {
  try {
    const pdfParse = (await import('pdf-parse')).default;
    const buffer = fs.readFileSync(filepath);
    const data = await pdfParse(buffer);
    return data.text?.trim() || '[No text extracted from PDF]';
  } catch (err) {
    return `[PDF parse error: ${(err as Error).message}]`;
  }
}

export async function parseDocx(filepath: string): Promise<string> {
  try {
    const mammoth = await import('mammoth');
    const result = await mammoth.extractRawText({ path: filepath });
    return result.value?.trim() || '[No text found in Word document]';
  } catch (err) {
    return `[DOCX parse error: ${(err as Error).message}]`;
  }
}

export async function parseExcel(filepath: string): Promise<string> {
  try {
    const xlsx = await import('node-xlsx');
    const workbook = xlsx.default.parse(filepath);
    const parts: string[] = [];
    for (const sheet of workbook) {
      const rows = (sheet.data as unknown[][])
        .filter((row) => row.some((cell) => cell !== null && cell !== undefined && cell !== ''))
        .map((row) => row.map((cell) => String(cell ?? '')).join('\t'));
      if (rows.length > 0) {
        parts.push(`=== Sheet: ${sheet.name} ===\n${rows.join('\n')}`);
      }
    }
    return parts.length > 0 ? parts.join('\n\n') : '[Empty Excel file]';
  } catch (err) {
    return `[Excel parse error: ${(err as Error).message}]`;
  }
}

export async function parseCsv(filepath: string): Promise<string> {
  try {
    const { parse } = await import('csv-parse/sync');
    const content = fs.readFileSync(filepath, 'utf-8');
    const records = parse(content, { skip_empty_lines: true, trim: true }) as string[][];
    return records.map((row) => row.join('\t')).join('\n');
  } catch (err) {
    return `[CSV parse error: ${(err as Error).message}]`;
  }
}

export function parseText(filepath: string): string {
  try {
    return fs.readFileSync(filepath, 'utf-8');
  } catch (err) {
    return `[Text read error: ${(err as Error).message}]`;
  }
}

export async function parseImage(filepath: string): Promise<string> {
  try {
    const Tesseract = await import('tesseract.js');
    const worker = await Tesseract.createWorker('eng', 1, { logger: () => {} });
    const { data } = await worker.recognize(filepath);
    await worker.terminate();
    return data.text?.trim() || '[No text detected in image]';
  } catch (err) {
    return `[Image OCR error: ${(err as Error).message}]`;
  }
}

export async function parseFile(filepath: string): Promise<string | null> {
  const ext = path.extname(filepath).toLowerCase();
  switch (ext) {
    case '.pdf':              return parsePdf(filepath);
    case '.docx': case '.doc': return parseDocx(filepath);
    case '.xlsx': case '.xls': return parseExcel(filepath);
    case '.csv':              return parseCsv(filepath);
    case '.txt': case '.md':  return parseText(filepath);
    case '.png': case '.jpg': case '.jpeg': case '.tiff': case '.bmp':
                              return parseImage(filepath);
    default:                  return null;
  }
}
