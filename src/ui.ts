// src/ui.ts
// Terminal UI helpers using chalk + cli-table3

import chalk from 'chalk';
import Table from 'cli-table3';
import type { IndexStats, IndexedFileInfo, SourceInfo, Config } from './types.js';

export function printBanner(): void {
  console.log();
  console.log(chalk.cyan('┌─────────────────────────────────────────────────┐'));
  console.log(chalk.cyan('│') + chalk.bold.cyan('  Drishti') + chalk.dim('  —  Natural Language Document Search  ') + chalk.cyan('│'));
  console.log(chalk.cyan('└─────────────────────────────────────────────────┘'));
  console.log();
}

export function printHelp(): void {
  const table = new Table({
    chars: { mid: '', 'left-mid': '', 'mid-mid': '', 'right-mid': '' },
    style: { 'padding-left': 2, 'padding-right': 2, border: ['dim'] },
  });
  table.push(
    [chalk.bold('Command'),       chalk.bold('Description')],
    [chalk.green('(just type)'),  'Ask any question in natural language'],
    [chalk.green('/list'),        'Show all indexed documents'],
    [chalk.green('/reindex'),     'Re-scan documents folder for new/changed files'],
    [chalk.green('/clear'),       'Clear conversation history'],
    [chalk.green('/config'),      'Show current configuration'],
    [chalk.green('/help'),        'Show this help'],
    [chalk.green('/quit'),        'Exit  (or Ctrl+C)'],
  );
  console.log(chalk.bold('\n  Commands'));
  console.log(table.toString());
  console.log();
}

export function printIndexStats(stats: IndexStats): void {
  console.log();
  console.log(chalk.bold.green('  ✓ Indexing complete'));
  console.log(chalk.green(`    Newly indexed      : ${stats.indexed}`));
  console.log(chalk.dim( `    Skipped (unchanged): ${stats.skipped}`));
  if (stats.failed > 0) console.log(chalk.red(`    Failed             : ${stats.failed}`));
  console.log(chalk.dim( `    Total files        : ${stats.total}`));
  console.log();
}

export function printFileList(files: IndexedFileInfo[]): void {
  if (files.length === 0) {
    console.log(chalk.yellow('\n  No documents indexed yet. Run /reindex.\n'));
    return;
  }
  const table = new Table({
    head: [chalk.bold('File'), chalk.bold('Type'), chalk.bold('Status')],
    style: { head: ['cyan'], border: ['dim'] },
    colWidths: [42, 22, 10],
  });
  for (const f of files) {
    table.push([
      f.name.length > 40 ? '…' + f.name.slice(-39) : f.name,
      f.filetype,
      f.exists ? chalk.green('✓') : chalk.red('missing'),
    ]);
  }
  console.log(`\n  ${chalk.bold('Indexed Documents')} (${files.length} files)`);
  console.log(table.toString());
  console.log();
}

export function printConfig(config: Config): void {
  const table = new Table({ style: { border: ['dim'] } });
  const masked = config.llmApiKey.length > 8
    ? '****' + config.llmApiKey.slice(-4)
    : config.llmProvider === 'ollama' ? chalk.dim('not needed') : chalk.red('NOT SET');
  table.push(
    [chalk.cyan('LLM provider'),     config.llmProvider],
    [chalk.cyan('LLM model'),        config.llmModel],
    [chalk.cyan('LLM API key'),      masked],
    [chalk.cyan('Documents path(s)'), config.docsPaths.join('\n')],
    [chalk.cyan('Index path'),       config.indexPath],
    [chalk.cyan('Embed model'),      config.embedModel],
    [chalk.cyan('Top-K'),            String(config.topK)],
    [chalk.cyan('Chunk size'),       String(config.chunkSize)],
  );
  console.log('\n  ' + chalk.bold('Configuration'));
  console.log(table.toString());
  console.log();
}

export function printSources(sources: SourceInfo[]): void {
  if (sources.length === 0) return;
  console.log();
  console.log(chalk.dim('  ── Sources ' + '─'.repeat(50)));
  for (const s of sources) {
    if (s.filetype === 'Web') {
      console.log(`  ${chalk.yellow('🌐')} ${chalk.yellow(s.filename)}  ${chalk.dim(s.filepath)}`);
    } else {
      const bar = chalk.green('█'.repeat(Math.round(s.score * 12))) + chalk.dim('░'.repeat(12 - Math.round(s.score * 12)));
      console.log(`  ${chalk.cyan(s.filename)}  ${chalk.dim('(' + s.filetype + ')')}  ${bar}  ${chalk.dim(s.score.toFixed(3))}`);
    }
  }
  console.log();
}

export function printDivider(label = ''): void {
  console.log(chalk.dim(`\n  ── ${label} ${'─'.repeat(Math.max(0, 56 - label.length))}`));
}

export function printErrors(errors: Array<{ field: string; message: string }>): void {
  console.log(chalk.red.bold('\n  Configuration errors:'));
  for (const e of errors) {
    console.log(`  ${chalk.red('✗')} ${chalk.bold(e.field)}: ${e.message}`);
  }
  console.log(`\n  ${chalk.dim('Copy')} ${chalk.cyan('.env.example')} ${chalk.dim('to')} ${chalk.cyan('.env')} ${chalk.dim('and fill in your values.')}\n`);
}