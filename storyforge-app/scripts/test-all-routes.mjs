#!/usr/bin/env node
/**
 * StoryForge — Automated Route Test Runner
 *
 * Runs all route scripts sequentially and checks that each triggers the expected ending.
 * Requires a running dev server on localhost:3000 and GEMINI_API_KEY set.
 *
 * Usage:
 *   GEMINI_API_KEY=xxx node scripts/test-all-routes.mjs
 *   npm run test:routes  (with GEMINI_API_KEY in env)
 */

import { execSync } from "node:child_process";
import * as path from "node:path";
import * as fs from "node:fs";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPORTS_DIR = path.join(__dirname, "reports");

const ROUTES = [
  { script: "route-a-justice.txt",        expectedEnding: "END01", label: "沉冤得雪" },
  { script: "route-b-silence.txt",        expectedEnding: "END05", label: "沉默的共谋" },
  { script: "route-c-xiaoyue-harmed.txt", expectedEnding: "END03", label: "林小月出事" },
  { script: "route-d-chen-hui-escaped.txt", expectedEnding: "END04", label: "陈慧消失" },
  { script: "route-e-survive.txt",        expectedEnding: "END02", label: "平安度过" },
];

// Map ending names to IDs (report stores Chinese names, not IDs)
const ENDING_NAME_TO_ID = {
  "沉冤得雪": "END01",
  "平安度过": "END02",
  "林小月出了意外": "END03",
  "陈慧消失了": "END04",
  "沉默的共谋": "END05",
};

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  dim: "\x1b[2m",
};

async function main() {
  console.log(`\n${C.bold}StoryForge Route Test Runner${C.reset}\n`);
  console.log(`${C.dim}${"═".repeat(60)}${C.reset}\n`);

  if (!process.env.GEMINI_API_KEY) {
    console.error(`${C.red}Error: GEMINI_API_KEY not set${C.reset}`);
    process.exit(1);
  }

  // Check server is running
  try {
    const res = await fetch("http://localhost:3000");
    if (!res.ok) throw new Error(`Status ${res.status}`);
  } catch {
    console.error(`${C.red}Error: Dev server not running on localhost:3000${C.reset}`);
    console.error(`${C.dim}Run: npm run dev${C.reset}`);
    process.exit(1);
  }

  const results = [];
  let passed = 0;
  let failed = 0;

  for (const route of ROUTES) {
    const scriptPath = path.join(__dirname, "scenarios", route.script);
    if (!fs.existsSync(scriptPath)) {
      console.log(`${C.yellow}SKIP${C.reset} ${route.script} — file not found`);
      results.push({ ...route, status: "SKIP", actual: null });
      continue;
    }

    console.log(`${C.cyan}RUN${C.reset}  ${route.script} → expecting ${route.expectedEnding} (${route.label})`);
    const startTime = Date.now();
    const startIso = new Date().toISOString().slice(0, 16); // for filtering old reports

    try {
      const output = execSync(
        `node scripts/play-cli.mjs --script scripts/scenarios/${route.script}`,
        {
          cwd: path.join(__dirname, ".."),
          timeout: 600_000, // 10 min max per route
          env: { ...process.env, NODE_NO_WARNINGS: "1" },
          encoding: "utf-8",
          stdio: ["pipe", "pipe", "pipe"],
        }
      );

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

      // Find the latest report JSON
      const reportFiles = fs.readdirSync(REPORTS_DIR)
        .filter(f => f.endsWith(".json") && f.includes(route.script.replace(".txt", "")))
        .sort()
        .reverse();

      let actualEnding = null;
      if (reportFiles.length > 0) {
        const report = JSON.parse(fs.readFileSync(path.join(REPORTS_DIR, reportFiles[0]), "utf-8"));
        const rawEnding = report.meta?.ending || report.ending || report.endingId || null;
        // Convert Chinese name to ID if needed
        actualEnding = rawEnding?.startsWith("END") ? rawEnding : (ENDING_NAME_TO_ID[rawEnding] || rawEnding);
      }

      // Fallback: parse output for ending ID or name
      if (!actualEnding) {
        const endMatch = output.match(/END\d{2}/g);
        if (endMatch) actualEnding = endMatch[endMatch.length - 1];
      }
      if (!actualEnding) {
        // Try matching ending names in output
        for (const [name, id] of Object.entries(ENDING_NAME_TO_ID)) {
          if (output.includes(name)) { actualEnding = id; break; }
        }
      }

      const pass = actualEnding === route.expectedEnding || actualEnding === route.label;
      if (pass) {
        console.log(`${C.green}PASS${C.reset} ${route.expectedEnding} ${route.label} ${C.dim}(${elapsed}s)${C.reset}`);
        passed++;
      } else {
        console.log(`${C.red}FAIL${C.reset} expected ${route.expectedEnding}, got ${actualEnding || "none"} ${C.dim}(${elapsed}s)${C.reset}`);
        failed++;
      }
      results.push({ ...route, status: pass ? "PASS" : "FAIL", actual: actualEnding, elapsed });
    } catch (err) {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`${C.red}ERROR${C.reset} ${route.script} — ${err.message?.slice(0, 80)} ${C.dim}(${elapsed}s)${C.reset}`);
      failed++;
      results.push({ ...route, status: "ERROR", actual: null, elapsed });
    }

    console.log();
  }

  // Summary
  console.log(`${C.dim}${"═".repeat(60)}${C.reset}`);
  console.log(`\n${C.bold}Results:${C.reset} ${C.green}${passed} passed${C.reset}, ${failed > 0 ? C.red : C.dim}${failed} failed${C.reset}, ${ROUTES.length} total\n`);

  for (const r of results) {
    const icon = r.status === "PASS" ? `${C.green}✅` : r.status === "SKIP" ? `${C.yellow}⏭` : `${C.red}❌`;
    console.log(`  ${icon} ${r.script.padEnd(30)} ${r.expectedEnding} ${r.label}${C.reset}`);
  }

  console.log();
  process.exit(failed > 0 ? 1 : 0);
}

main();
