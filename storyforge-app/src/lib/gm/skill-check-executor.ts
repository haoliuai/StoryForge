/**
 * Skill Check Executor — 技能检定执行器
 * GM 提议检定，代码执行判定（确定性：playerLevel >= difficulty）
 * 保留失败重试机制（相关线索降低难度）
 */

import type { GMSkillCheck } from "../types/gm";
import type { GameState } from "../types/game-state";
import type { SkillCheckResult, FailedCheck } from "../types/action";

const SKILL_NAMES: Record<string, string> = {
  perception: "感知力",
  persuasion: "说服力",
  courage: "胆量",
  technical: "技术",
  stealth: "隐匿",
};

export interface SkillCheckExecutionResult {
  results: SkillCheckResult[];
  allPassed: boolean;
  newFailedChecks: FailedCheck[];
  /** Discoveries that should be removed due to failed checks */
  gatedDiscoveries: string[];
}

/**
 * Execute skill checks proposed by the GM.
 * Also checks if this is a retry of a previously failed check (with reduced difficulty).
 */
export function executeSkillChecks(
  checks: GMSkillCheck[],
  state: GameState
): SkillCheckExecutionResult {
  const results: SkillCheckResult[] = [];
  const newFailedChecks: FailedCheck[] = [];
  const gatedDiscoveries: string[] = [];
  let allPassed = true;

  for (const check of checks) {
    const playerLevel = state.skillLevels[check.skill] || 0;
    const checkId = `${check.skill}_${check.reason.slice(0, 20)}`;

    // Check if this is a retry of a previous failed check
    let effectiveDifficulty = check.difficulty;
    const previousFail = state.failedChecks.find(
      (fc) => fc.skill === check.skill && fc.description === check.reason
    );
    if (previousFail) {
      effectiveDifficulty = previousFail.currentDifficulty;
    }

    const passed = playerLevel >= effectiveDifficulty;

    results.push({
      skill: check.skill,
      skillName: SKILL_NAMES[check.skill] || check.skill,
      playerLevel,
      difficulty: effectiveDifficulty,
      passed,
      checkId,
      retryable: true,
    });

    if (!passed) {
      allPassed = false;

      // Record failed check for retry system
      if (!previousFail) {
        newFailedChecks.push({
          checkId,
          skill: check.skill,
          originalDifficulty: check.difficulty,
          currentDifficulty: check.difficulty,
          location: state.currentLocation,
          description: check.reason,
          relatedClueIds: [], // GM doesn't specify related clues; filled by scenario data
          failedAtTurn: state.currentTurn,
          retryCount: 0,
          maxRetries: -1, // unlimited by default
        });
      } else {
        previousFail.retryCount += 1;
      }

      // Collect gated discoveries
      if (check.gatesDiscovery) {
        gatedDiscoveries.push(...check.gatesDiscovery);
      }
    }
  }

  return { results, allPassed, newFailedChecks, gatedDiscoveries };
}

/**
 * Update failed check difficulties when new clues are discovered.
 * Each related clue reduces difficulty by 1.
 */
export function updateFailedCheckDifficulties(
  state: GameState,
  newClueIds: string[]
): void {
  for (const failedCheck of state.failedChecks) {
    for (const clueId of newClueIds) {
      if (failedCheck.relatedClueIds.includes(clueId)) {
        failedCheck.currentDifficulty = Math.max(0, failedCheck.currentDifficulty - 1);
      }
    }
  }
}
