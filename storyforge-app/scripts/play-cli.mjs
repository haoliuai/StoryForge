#!/usr/bin/env node
/**
 * StoryForge Terminal Test Client
 *
 * 用法：
 *   交互模式：  node scripts/play-cli.mjs
 *   剧本模式：  node scripts/play-cli.mjs --script scripts/scenarios/route-a.txt
 *   自动模式：  node scripts/play-cli.mjs --auto
 *
 * 环境变量：
 *   GEMINI_API_KEY=xxx        必须，GM 调用 Gemini
 *   BASE_URL=http://...       默认 http://localhost:3000
 *   GEMINI_MODEL=xxx          默认 gemini-2.5-flash
 *   TOKEN_BUDGET=50000        单次测试 token 预算警告阈值（默认 200000）
 */

import * as readline from "node:readline";
import * as fs        from "node:fs";
import * as path      from "node:path";
import { fileURLToPath } from "node:url";

const __dirname   = path.dirname(fileURLToPath(import.meta.url));
const BASE_URL    = process.env.BASE_URL    || "http://localhost:3000";
const GEMINI_KEY  = process.env.GEMINI_API_KEY || "";
const MODEL       = process.env.GEMINI_MODEL   || "gemini-2.5-flash";
const TOKEN_WARN  = parseInt(process.env.TOKEN_BUDGET || "200000", 10);
const TOKEN_HARD  = TOKEN_WARN * 2.5;   // Hard stop

const LLM_CONFIG = GEMINI_KEY
  ? { provider: "gemini", model: MODEL, apiKey: GEMINI_KEY, temperature: 0.7 }
  : null;

// ─── ANSI Colors ──────────────────────────────────────────────
const C = {
  reset:   "\x1b[0m",
  bold:    "\x1b[1m",
  dim:     "\x1b[2m",
  red:     "\x1b[31m",
  green:   "\x1b[32m",
  yellow:  "\x1b[33m",
  blue:    "\x1b[34m",
  magenta: "\x1b[35m",
  cyan:    "\x1b[36m",
  gray:    "\x1b[90m",
};
const SEP  = C.dim    + "─".repeat(60) + C.reset;
const SEP2 = C.bold   + "═".repeat(60) + C.reset;

// ─── Session State (for report) ───────────────────────────────
const session = {
  startTime:     new Date(),
  route:         "interactive",
  turns:         [],          // { turn, action, cluesGained, itemsGained, locationAfter, tokens }
  totalTokens:   0,
  totalCost:     0,
  callCount:     0,
  peakTurnTokens: 0,
  peakTurn:      0,
  ending:        null,
  endingTriggered: false,
  finalState:    null,
};

// ─── Report Generation ────────────────────────────────────────
function saveReport(state) {
  const reportsDir = path.join(__dirname, "reports");
  if (!fs.existsSync(reportsDir)) fs.mkdirSync(reportsDir, { recursive: true });

  const ts    = session.startTime.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const slug  = session.route.replace(/[^a-z0-9]/gi, "-").toLowerCase();
  const base  = path.join(reportsDir, `${ts}_${slug}`);

  const allClues    = (state?.discoveredClues || []);
  const allItems    = (state?.inventory       || []);
  const flags       = (state?.globalFlags     || {});
  const worldFacts  = (state?.worldFacts      || []);

  // Build JSON report
  const report = {
    meta: {
      timestamp:       session.startTime.toISOString(),
      route:           session.route,
      totalTurns:      session.turns.length,
      ending:          session.ending,
      endingTriggered: session.endingTriggered,
      durationSec:     Math.round((Date.now() - session.startTime.getTime()) / 1000),
    },
    tokens: {
      totalTokens:      session.totalTokens,
      totalCostUSD:     parseFloat(session.totalCost.toFixed(4)),
      callCount:        session.callCount,
      avgTokensPerTurn: session.turns.length
        ? Math.round(session.totalTokens / session.turns.length)
        : 0,
      peakTurn:         session.peakTurn,
      peakTurnTokens:   session.peakTurnTokens,
    },
    gameOutcome: {
      cluesFound:    allClues,
      itemsFound:    allItems,
      endingFlags:   flags,
      finalLocation: state?.currentLocation || "unknown",
      worldFacts:    worldFacts.filter(f => f.visible).map(f => f.id),
    },
    perTurn: session.turns,
    issues:  [],   // filled by analyst agent
  };

  fs.writeFileSync(`${base}.json`, JSON.stringify(report, null, 2), "utf-8");

  // Build Markdown report
  const endingBadge = session.endingTriggered
    ? `✅ ${session.ending}`
    : `❌ 未触发目标结局（实际结局: ${session.ending || "游戏未结束"}）`;

  const tokensBudgetStatus = session.totalTokens > TOKEN_WARN
    ? `⚠️ 超出预算 ${TOKEN_WARN.toLocaleString()} tokens`
    : `✅ 在预算内`;

  const turnTable = session.turns.map(t => {
    const clues = t.cluesGained.length ? t.cluesGained.join(", ") : "—";
    const items = t.itemsGained.length ? t.itemsGained.join(", ") : "—";
    return `| T${t.turn} | ${t.action.slice(0, 18)} | ${clues} | ${items} | ${t.locationAfter} | ${(t.tokens || 0).toLocaleString()} |`;
  }).join("\n");

  const keyFlags = ["chen_hui_confronted", "basement_accessible", "lin_xiaoyue_appeared",
                    "dawn_breaks", "dawn_approaching", "chose_silence"]
    .map(f => `${flags[f] || worldFacts.find(w => w.id === f) ? "✅" : "❌"} \`${f}\``)
    .join("  \n");

  const md = `# 测试报告 — ${session.route}
> 生成时间: ${session.startTime.toLocaleString("zh-CN")}

## 结局
${endingBadge}

## Token 消耗
| 指标 | 值 |
|---|---|
| 总计 | ${session.totalTokens.toLocaleString()} tokens |
| 估算费用 | $${session.totalCost.toFixed(4)} |
| API 调用次数 | ${session.callCount} |
| 每轮均值 | ${report.tokens.avgTokensPerTurn.toLocaleString()} tokens |
| 峰值轮次 | T${session.peakTurn} (${session.peakTurnTokens.toLocaleString()} tokens) |
| 预算状态 | ${tokensBudgetStatus} |

## 游戏结果
- **最终位置**: ${state?.currentLocation || "unknown"}
- **发现线索(${allClues.length})**: ${allClues.join(" · ") || "无"}
- **背包物品(${allItems.length})**: ${allItems.join(" · ") || "无"}

## 关键 Flag 状态
${keyFlags}

## 逐轮摘要
| 轮次 | 行动 | 线索 | 物品 | 位置 | Tokens |
|---|---|---|---|---|---|
${turnTable}

## 待分析问题
<!-- 由分析 Agent 填写 -->
`;

  fs.writeFileSync(`${base}.md`, md, "utf-8");

  return { jsonPath: `${base}.json`, mdPath: `${base}.md` };
}

// ─── Token Tracking ───────────────────────────────────────────
// API returns RUNNING SESSION TOTAL each call — use it directly, compute per-turn delta
let _prevTokenTotal = 0;

function trackTokens(tokenUsage, turn) {
  if (!tokenUsage) return 0;
  const sessionTotal = tokenUsage.totalTokens || 0;
  const sessionCost  = tokenUsage.estimatedCostUSD || 0;
  const turnDelta    = sessionTotal - _prevTokenTotal;
  _prevTokenTotal    = sessionTotal;

  // Use authoritative session total from API
  session.totalTokens = sessionTotal;
  session.totalCost   = sessionCost;
  session.callCount   = tokenUsage.calls || session.callCount;

  if (turnDelta > session.peakTurnTokens) {
    session.peakTurnTokens = turnDelta;
    session.peakTurn       = turn;
  }

  const t = turnDelta;

  // Budget warnings
  if (session.totalTokens > TOKEN_HARD) {
    console.error(C.red + `\n🚫 Token 硬上限触发：已消耗 ${session.totalTokens.toLocaleString()}，停止测试。` + C.reset);
    process.exit(1);
  }
  if (session.totalTokens > TOKEN_WARN) {
    console.log(C.yellow + `⚠ Token 预算警告：已消耗 ${session.totalTokens.toLocaleString()} / ${TOKEN_WARN.toLocaleString()}` + C.reset);
  }

  return t;
}

// ─── Render Helpers ───────────────────────────────────────────
function renderHeader(state) {
  const facts      = state.worldFacts || [];
  const hasPower   = facts.some(f => f.id === "power_out");
  const hasStorm   = facts.some(f => f.id === "storm_intensified");
  const badges     = [
    hasPower ? C.yellow + "⚡断电" + C.reset : "",
    hasStorm ? C.blue   + "🌨暴风雪" + C.reset : "",
  ].filter(Boolean).join("  ");
  console.log();
  console.log(SEP2);
  console.log(
    C.bold + `  第 ${state.currentTurn || 1} 轮` + C.reset +
    C.dim  + `  |  ${state.currentPhase || ""}` + C.reset +
    (badges ? "  |  " + badges : "")
  );
  console.log(SEP2);
}

function renderNarration(text, type) {
  if (!text?.trim()) return;
  if (type === "inner_voice") {
    let color = C.magenta;
    if (text.startsWith("感知"))  color = C.cyan;
    if (text.startsWith("说服"))  color = C.yellow;
    if (text.startsWith("胆量"))  color = C.red;
    if (text.startsWith("技术"))  color = C.green;
    console.log(C.dim + "  " + color + text + C.reset);
    return;
  }
  if (type === "skill_check") {
    const ok = text.includes("通过");
    console.log("  " + (ok ? C.green + "✓" : C.red + "✗") + C.reset + C.dim + " " + text + C.reset);
    return;
  }
  if (type === "event") {
    console.log(); console.log(C.yellow + "! " + text + C.reset); return;
  }
  if (type === "ending") {
    console.log(); console.log(SEP2);
    text.split("\n").forEach(l => console.log(C.bold + C.yellow + "  " + l + C.reset));
    console.log(SEP2); return;
  }
  if (type === "scene") {
    console.log(); console.log(C.dim + text + C.reset); return;
  }
  if (type === "private") {
    console.log(); console.log(C.dim + "【私有信息】" + text + C.reset); return;
  }
  // result / npc_action
  console.log();
  text.split("\n").forEach(l => { if (l.trim()) console.log("  " + l); });
}

function renderSidebar(state, scenario) {
  const SKILL_ICON = { perception:"👁", persuasion:"💬", courage:"🔥", technical:"🔧", stealth:"🤫" };
  const SKILL_NAME = { perception:"感知", persuasion:"说服", courage:"胆量", technical:"技术", stealth:"隐匿" };
  const REL_DOT    = { trust: C.green+"●"+C.reset, hostile: C.red+"●"+C.reset,
                       cautious: C.yellow+"●"+C.reset, dead: C.gray+"✕"+C.reset };

  console.log(); console.log(SEP);
  console.log(C.bold + "📍 " + (state.currentLocation || "?") + C.reset);

  // NPCs
  if (scenario?.npcs?.length) {
    const npcStr = scenario.npcs.map(n => {
      const rel = state.npcRelationships?.[n.id];
      const dot = REL_DOT[rel?.status] || C.dim + "●" + C.reset;
      return `${dot} ${n.name}${C.dim}(${n.location})${C.reset}`;
    }).join("  ");
    console.log("👤 " + npcStr);
  }

  // Skills
  const skills = state.skillLevels || {};
  const skillStr = Object.entries(skills)
    .map(([k,v]) => `${SKILL_ICON[k]||"?"}${SKILL_NAME[k]||k}${C.yellow}${v}${C.reset}`)
    .join("  ");
  if (skillStr) console.log("🎭 " + skillStr);

  // Clues
  const clues = state.discoveredClues || [];
  console.log(C.bold + `🗂  线索(${clues.length}): ` + C.reset +
    (clues.length ? clues.map(c => C.cyan + c + C.reset).join(" · ") : C.dim + "暂无" + C.reset));

  // Inventory
  const items = state.inventory || [];
  console.log(C.bold + `🎒 背包(${items.length}): ` + C.reset +
    (items.length ? items.map(i => C.green + i + C.reset).join(" · ") : C.dim + "空" + C.reset));

  // World facts
  const vfacts = (state.worldFacts || []).filter(f => f.visible);
  if (vfacts.length) {
    console.log(C.bold + `🌍 世界事实:` + C.reset);
    vfacts.slice(-5).forEach(f => console.log(C.dim + `   • [${f.category}] ${f.description}` + C.reset));
    if (vfacts.length > 5) console.log(C.dim + `   … 还有 ${vfacts.length - 5} 条` + C.reset);
  }

  // Failed checks
  const fc = state.failedChecks || [];
  if (fc.length) {
    console.log(C.bold + `⚠  失败检定(${fc.length}):` + C.reset);
    fc.forEach(c => {
      const ok = (skills[c.skill] || 0) >= c.currentDifficulty;
      console.log(C.dim + `   ${c.description} [${ok ? C.green+"可重试"+C.reset+C.dim : C.red+"不足"+C.reset+C.dim}]` + C.reset);
    });
  }

  // Token summary line
  if (session.totalTokens > 0) {
    console.log(C.dim + `📊 本次消耗: ${session.totalTokens.toLocaleString()} tokens  $${session.totalCost.toFixed(4)}  (${session.callCount}次调用)` + C.reset);
  }

  console.log(SEP);
}

// ─── API Calls ────────────────────────────────────────────────
async function startGame() {
  const res = await fetch(`${BASE_URL}/api/game/start`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  });
  if (!res.ok) throw new Error(`Start failed: ${res.status} ${await res.text()}`);
  return res.json();
}

async function sendAction(input, mode = "commit") {
  const body = { rawInput: input, mode };
  if (LLM_CONFIG) body.llmConfig = LLM_CONFIG;
  const res = await fetch(`${BASE_URL}/api/game/action`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Action failed: ${res.status} ${await res.text()}`);
  return res.json();
}

async function getScenario() {
  const res = await fetch(`${BASE_URL}/api/game/scenario`);
  return res.ok ? res.json() : null;
}

// ─── Render Full Turn ─────────────────────────────────────────
function renderTurn(data, scenario, playerInput, prevState) {
  const state    = data.gameState;
  const prevClues = prevState?.discoveredClues || [];
  const prevItems = prevState?.inventory       || [];
  const newClues  = (state.discoveredClues || []).filter(c => !prevClues.includes(c));
  const newItems  = (state.inventory       || []).filter(i => !prevItems.includes(i));
  const turnNum   = state.currentTurn || 1;

  // Record in session (trackTokens returns per-turn delta)
  const turnTokens = trackTokens(data.tokenUsage, turnNum);
  session.turns.push({
    turn:          turnNum - 1,   // turn BEFORE advancing
    action:        playerInput,
    cluesGained:   newClues,
    itemsGained:   newItems,
    locationAfter: state.currentLocation,
    tokens:        turnTokens,
  });

  // Echo player input
  if (playerInput) {
    console.log();
    console.log(C.bold + C.blue + "> " + playerInput + C.reset);
  }

  // Render log entries
  const log        = state.narrativeLog || [];
  const prevLogLen = prevState?._logLen || 0;
  const newEntries = log.slice(prevLogLen);

  for (const e of newEntries) {
    renderNarration(e.text, e.type);
  }

  // Token line
  if (data.tokenUsage) {
    const t  = data.tokenUsage.totalTokens || 0;
    const cost = data.tokenUsage.estimatedCostUSD;
    console.log(C.dim + `\n  [本轮 ${t.toLocaleString()} tokens${cost ? ` / $${cost.toFixed(4)}` : ""}  累计 $${session.totalCost.toFixed(4)}]` + C.reset);
  }

  if (data.endingNarration) {
    session.ending = state.endingId || "结局";
    session.endingTriggered = true;
    renderNarration(data.endingNarration, "ending");
  }

  renderSidebar(state, scenario);
  renderHeader(state);

  // Store log length for next diff
  state._logLen = log.length;

  return state;
}

// ─── Main ─────────────────────────────────────────────────────
async function main() {
  const args       = process.argv.slice(2);
  const scriptFile = args.includes("--script") ? args[args.indexOf("--script") + 1] : null;
  const autoMode   = args.includes("--auto");
  const noReport   = args.includes("--no-report");

  if (args.includes("--help") || args.includes("-h")) {
    console.log(`
StoryForge CLI 测试客户端

用法:
  node scripts/play-cli.mjs                        交互模式
  node scripts/play-cli.mjs --script <file.txt>    剧本模式
  node scripts/play-cli.mjs --auto                 自动路线
  node scripts/play-cli.mjs --no-report            不生成报告

内置命令（交互模式）:
  /state   显示状态栏     /facts   所有世界事实
  /flags   全局标志        /log     叙事日志
  /report  立刻保存报告    /quit    退出

环境变量:
  GEMINI_API_KEY    Gemini API key
  BASE_URL          服务器地址（默认 http://localhost:3000）
  TOKEN_BUDGET      预算阈值（默认 200000）
`);
    process.exit(0);
  }

  // Check server
  try { await fetch(`${BASE_URL}/api/game/scenario`); }
  catch { console.error(C.red + `\n无法连接 ${BASE_URL}，请先运行: npm run dev\n` + C.reset); process.exit(1); }

  if (!GEMINI_KEY) {
    console.log(C.yellow + "\n⚠ 未设置 GEMINI_API_KEY，将使用 fallback 叙事。\n" + C.reset);
  }

  // Set route name for report
  if (scriptFile)  session.route = path.basename(scriptFile, ".txt");
  else if (autoMode) session.route = "auto-route";

  // Start game
  console.log(C.bold + "\n正在初始化游戏…\n" + C.reset);
  const startData = await startGame();
  const scenarioData = await getScenario();
  const scenario     = scenarioData?.scenario || null;

  renderHeader(startData.gameState);
  const openLog = startData.gameState.narrativeLog || [];
  openLog.forEach(e => renderNarration(e.text, e.type));
  renderSidebar(startData.gameState, scenario);
  startData.gameState._logLen = openLog.length;

  // Action queue
  let actionQueue = [];
  if (scriptFile) {
    actionQueue = fs.readFileSync(scriptFile, "utf-8")
      .split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("#"));
    console.log(C.cyan + `\n[剧本模式] ${actionQueue.length} 个动作 — ${session.route}\n` + C.reset);
  } else if (autoMode) {
    actionQueue = [
      "搜索前台柜台",
      "问陈慧：老板去哪里了",
      "去厨房",
      "跟老张聊聊十一年前的事故，当时谁最后下了地下室",
      "观察大厅，和壁炉边的人搭话",
      "把方远的采访本放在桌上，告诉她我是记者，来这里是为了林薇",
      "请林小月把她知道的告诉我",
      "去员工区",
      "搜索储物柜",
      "搜索办公桌",
      "去地下室入口",
      "用地下室钥匙开门，进入地下室",
      "仔细检查楼梯间墙上的深色痕迹",
      "搜索发电机附近的地面",
      "走向赵明，让他告诉我真相",
      "回到大厅，找陈慧当面对质",
      "陈慧，十一年前你推下了林薇。今晚你又推了赵明。楼梯上的血，玉镯，赵明和老张都亲眼所见。你无处可逃了",
      "把林薇的信件放在陈慧面前，等她的反应",
    ];
    console.log(C.cyan + `\n[自动模式] ${actionQueue.length} 个预设动作\n` + C.reset);
  }

  let currentState = startData.gameState;
  let isEnded      = false;

  // Helper to save report
  const finalize = () => {
    session.finalState = currentState;
    if (!noReport) {
      const paths = saveReport(currentState);
      console.log(C.green + `\n📄 报告已保存:\n  ${paths.jsonPath}\n  ${paths.mdPath}` + C.reset);
    }
  };

  // Batch execution
  if (actionQueue.length > 0) {
    for (const action of actionQueue) {
      if (isEnded) break;
      console.log(C.cyan + `\n[自动] ${action}` + C.reset);
      try {
        const prev = { ...currentState, discoveredClues: [...(currentState.discoveredClues||[])], inventory: [...(currentState.inventory||[])], _logLen: currentState._logLen };
        const data = await sendAction(action);
        currentState = renderTurn(data, scenario, action, prev);
        isEnded = currentState.isEnded || !!data.endingNarration;
        if (!isEnded && data.endingNarration) isEnded = true;
        await new Promise(r => setTimeout(r, 300));
      } catch (e) {
        console.error(C.red + `动作失败: ${e.message}` + C.reset);
      }
    }
    if (isEnded) {
      finalize();
      process.exit(0);
    }
    console.log(C.dim + "\n[剧本执行完毕，切换到交互模式]\n" + C.reset);
    finalize();
  }

  // Interactive
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  process.stdout.write(C.bold + C.green + "\n> " + C.reset);

  rl.on("line", async (line) => {
    const input = line.trim();
    if (!input) { process.stdout.write(C.bold + C.green + "\n> " + C.reset); return; }

    // Meta commands
    if (input === "/quit" || input === "/q" || input === "/exit") {
      finalize(); process.exit(0);
    }
    if (input === "/report") {
      const paths = saveReport(currentState);
      console.log(C.green + `报告已保存:\n  ${paths.jsonPath}\n  ${paths.mdPath}` + C.reset);
      process.stdout.write(C.bold + C.green + "\n> " + C.reset); return;
    }
    if (input === "/state") { renderSidebar(currentState, scenario); process.stdout.write(C.bold + C.green + "\n> " + C.reset); return; }
    if (input === "/facts") {
      (currentState.worldFacts || []).forEach(f =>
        console.log(`  ${f.visible?"":"[隐藏]"}[T${f.createdAtTurn}][${f.category}] ${C.cyan}${f.id}${C.reset}: ${f.description}`)
      );
      process.stdout.write(C.bold + C.green + "\n> " + C.reset); return;
    }
    if (input === "/flags") {
      Object.entries(currentState.globalFlags || {}).forEach(([k,v]) =>
        console.log(`  ${C.yellow}${k}${C.reset} = ${JSON.stringify(v)}`)
      );
      process.stdout.write(C.bold + C.green + "\n> " + C.reset); return;
    }
    if (input === "/log") {
      (currentState.narrativeLog || []).slice(-20).forEach(e =>
        console.log(C.dim + `  [T${e.turn}][${e.type}] ${(e.text||"").slice(0, 80)}` + C.reset)
      );
      process.stdout.write(C.bold + C.green + "\n> " + C.reset); return;
    }

    if (isEnded) { console.log(C.dim + "游戏已结束。" + C.reset); process.stdout.write(C.bold + C.green + "\n> " + C.reset); return; }

    const mode        = input.startsWith("?") ? "trial" : "commit";
    const actualInput = mode === "trial" ? input.slice(1).trim() : input;

    try {
      process.stdout.write(C.dim + "  GM 思考中…" + C.reset + "\r");
      const prev = { ...currentState, discoveredClues: [...(currentState.discoveredClues||[])], inventory: [...(currentState.inventory||[])], _logLen: currentState._logLen };
      const data = await sendAction(actualInput, mode);
      process.stdout.write("                    \r");
      currentState = renderTurn(data, scenario, actualInput, prev);
      isEnded = currentState.isEnded || !!data.endingNarration;
      if (isEnded) { finalize(); process.exit(0); }
    } catch (e) {
      process.stdout.write("                    \r");
      console.error(C.red + `\n错误: ${e.message}` + C.reset);
    }
    process.stdout.write(C.bold + C.green + "\n> " + C.reset);
  });

  rl.on("close", () => { finalize(); process.exit(0); });
}

main().catch(e => { console.error(C.red + "Fatal: " + e.message + C.reset); process.exit(1); });
