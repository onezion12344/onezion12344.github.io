#!/usr/bin/env node
/**
 * Print stored subscriptions as CSV.
 *
 *   node export.mjs                    # all lists
 *   node export.mjs --list onedse-open # one list
 *   node export.mjs --file /path/subscriptions.jsonl
 *
 * The data file defaults to DATA_FILE, then ./data/subscriptions.jsonl next to
 * this script. On A1 the service runs from
 * /home/ubuntu/orca/projects/site-signup/ with its data in
 * /home/ubuntu/orca/projects/site-signup/data/subscriptions.jsonl.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const COLUMNS = ["email", "list", "project", "source", "locale", "timestamp"];

let listFilter = "";
let file =
  process.env.DATA_FILE ||
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "data", "subscriptions.jsonl");

const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--list") {
    listFilter = args[++i] || "";
  } else if (args[i] === "--file") {
    file = args[++i] || file;
  } else if (args[i] === "--help" || args[i] === "-h") {
    console.log("Usage: node export.mjs [--list <list>] [--file <path>]");
    console.log(`Lists: onedse-open, blog. Default file: ${file}`);
    process.exit(0);
  } else {
    console.error(`Unknown argument: ${args[i]}`);
    process.exit(2);
  }
}

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

console.log(COLUMNS.join(","));

if (!fs.existsSync(file)) {
  console.error(`No data file yet: ${file}`);
  process.exit(0);
}

for (const line of fs.readFileSync(file, "utf8").split("\n")) {
  if (!line.trim()) continue;
  let record;
  try {
    record = JSON.parse(line);
  } catch {
    continue;
  }
  if (!record || typeof record.email !== "string") continue;
  if (listFilter && record.list !== listFilter) continue;
  console.log(COLUMNS.map((column) => csvCell(record[column])).join(","));
}
