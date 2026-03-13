#!/usr/bin/env node
// src/main.ts

import "dotenv/config";
import { initArizeTracing } from "./observability/arize.js";

initArizeTracing();

//Temporary - remove after confirming
setTimeout(async () => {
  const { flushTraces } = await import("./observability/arize.js");
  await flushTraces();
  console.log("🔍 Check Arize dashboard now for traces");
}, 5000);

import * as readline from "readline";
import chalk from "chalk";
import ora from "ora";
import { loadConfig, validateConfig } from "./config.js";
import { DocumentIndexer } from "./documentIndexer.js";
import { DocumentQuerier } from "./documentQuerier.js";
import {
  printBanner,
  printHelp,
  printIndexStats,
  printFileList,
  printConfig,
  printSources,
  printDivider,
  printErrors,
} from "./ui.js";

async function main() {
  printBanner();

  // ── Config ──────────────────────────────────────────────────────────────────
  const config = loadConfig();
  const errors = validateConfig(config);
  if (errors.length > 0) {
    printErrors(errors);
    process.exit(1);
  }

  printConfig(config);

  // ── Indexing ─────────────────────────────────────────────────────────────────
  const indexer = new DocumentIndexer(config);
  const indexSpinner = ora("Indexing documents...").start();

  try {
    const stats = await indexer.indexDocuments(false, (filename, current, total) => {
      indexSpinner.text = `Indexing [${current}/${total}]: ${filename}`;
    });
    indexSpinner.succeed("Documents indexed");
    printIndexStats(stats);
  } catch (err) {
    indexSpinner.fail("Failed to index documents");
    console.error(err);
    process.exit(1);
  }

  const indexedFiles = indexer.listIndexedFiles();
  printFileList(indexedFiles);
  console.log(chalk.dim(`Total chunks in index: ${indexer.chunkCount()}\n`));

  // ── Chat loop ────────────────────────────────────────────────────────────────
  const querier = new DocumentQuerier(indexer, config);

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  printHelp();
  printDivider();

  const askQuestion = () => {
    rl.question(chalk.green("\n🔍 Ask Drishti: "), async (input) => {
      const query = input.trim();

      if (!query) {
        askQuestion();
        return;
      }

      // ── Commands ─────────────────────────────────────────────────────────────
      if (query === "/exit" || query === "/quit") {
        console.log(chalk.yellow("\n👋 Goodbye!\n"));
        rl.close();
        process.exit(0);
      }

      if (query === "/help") {
        printHelp();
        askQuestion();
        return;
      }

      if (query === "/config") {
        printConfig(config);
        askQuestion();
        return;
      }

      if (query === "/history") {
        console.log(chalk.dim(`\nConversation turns: ${querier.historyLength}`));
        askQuestion();
        return;
      }

      if (query === "/clear") {
        querier.clearHistory();
        console.log(chalk.yellow("\n🗑️  Conversation history cleared."));
        askQuestion();
        return;
      }

      if (query === "/reindex") {
        const reindexSpinner = ora("Re-indexing all documents...").start();
        try {
          const stats = await indexer.indexDocuments(true, (filename, current, total) => {
            reindexSpinner.text = `Re-indexing [${current}/${total}]: ${filename}`;
          });
          reindexSpinner.succeed("Re-index complete");
          printIndexStats(stats);
        } catch (err) {
          reindexSpinner.fail("Re-index failed");
          console.error(err);
        }
        askQuestion();
        return;
      }

      // ── Query ─────────────────────────────────────────────────────────────────
      const querySpinner = ora("Searching knowledge base...").start();
      process.stdout.write("\n");

      try {
        const result = await querier.query(
          query,
          (token) => {
            querySpinner.stop();
            process.stdout.write(token);
          },
          (status) => {
            querySpinner.text = status;
          }
        );

        querySpinner.stop();
        console.log(chalk.bold("\n"));
        printSources(result.sources);
        printDivider();
      } catch (err) {
        querySpinner.fail("Query failed");
        console.error(err);
      }

      askQuestion();
    });
  };

  askQuestion();
}

// ── Entry point ───────────────────────────────────────────────────────────────
process.on("uncaughtException", (err) => {
  console.error(chalk.red("\n💥 Uncaught Exception:"), err);
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  console.error(chalk.red("\n💥 Unhandled Rejection:"), reason);
  process.exit(1);
});

main().catch((err) => {
  console.error(chalk.red("\n💥 Fatal error:"), err);
  process.exit(1);
});