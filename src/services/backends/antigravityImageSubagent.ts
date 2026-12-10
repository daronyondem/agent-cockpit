import fsp from 'fs/promises';
import path from 'path';
import { setTimeout as delay } from 'timers/promises';

const SAFE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUBAGENT_ID_RE = /"conversationId"\s*:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/gi;
const IMAGE_PATH_RE = /(\/[^\s"'<>`]+?\.(?:png|jpe?g|gif|webp|bmp|svg))/gi;
const DEFAULT_WAIT_MS = 180_000;
const POLL_MS = 250;

export interface TranscriptStepLine {
  step_index?: number;
  source?: string;
  type?: string;
  status?: string;
  content?: string;
  tool_calls?: Array<{ name?: string; args?: Record<string, unknown> }>;
}

export interface SubagentWaitOutcome {
  subagentIds: string[];
  reportedImagePaths: string[];
  wakeUpText: string;
}

export async function readTranscriptLines(brainRoot: string | undefined, convId: string): Promise<TranscriptStepLine[]> {
  if (!brainRoot || !path.isAbsolute(brainRoot) || !SAFE_UUID.test(convId)) return [];
  const logPath = path.join(brainRoot, convId, '.system_generated', 'logs', 'transcript_full.jsonl');
  try {
    const stat = await fsp.lstat(logPath);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > 16 * 1024 * 1024) return [];
    const raw = await fsp.readFile(logPath, 'utf8');
    const out: TranscriptStepLine[] = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          out.push(parsed as TranscriptStepLine);
        }
      } catch {
        // Ignore partial trailing line while agy is flushing.
      }
    }
    return out;
  } catch {
    return [];
  }
}

function extractImagePathsFromText(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(IMAGE_PATH_RE)) {
    const candidate = match[1];
    if (candidate && !candidate.includes('/.user_uploaded/') && !found.includes(candidate)) {
      found.push(candidate);
    }
  }
  return found;
}

function extractSpawnedImageSubagentIds(lines: readonly TranscriptStepLine[]): string[] {
  const ids: string[] = [];
  let awaitingImageSubagentResult = false;
  for (const step of lines) {
    if (step.type === 'PLANNER_RESPONSE' && Array.isArray(step.tool_calls)) {
      const hasImgSub = step.tool_calls.some(tc => {
        if (tc?.name !== 'invoke_subagent' || !tc.args) return false;
        if (tc.args.TypeName === 'image-generator') return true;
        if (Array.isArray(tc.args.Subagents)) {
          return tc.args.Subagents.some(s => s && typeof s === 'object' && (s as Record<string, unknown>).TypeName === 'image-generator');
        }
        return false;
      });
      if (hasImgSub) awaitingImageSubagentResult = true;
    } else if (awaitingImageSubagentResult && step.type === 'GENERIC' && typeof step.content === 'string') {
      for (const match of step.content.matchAll(SUBAGENT_ID_RE)) {
        if (match[1] && !ids.includes(match[1])) ids.push(match[1]);
      }
      awaitingImageSubagentResult = false;
    }
  }
  return ids;
}

function inspectSubagentCompletion(lines: readonly TranscriptStepLine[]): {
  done: boolean;
  reportedPaths: string[];
} {
  let sendMessageIndex = -1;
  let terminalError = false;
  const reportedPaths: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const step = lines[i];
    if (step.type === 'ERROR' || step.status === 'ERROR' || step.status === 'FAILED') {
      terminalError = true;
    }
    if (step.type === 'PLANNER_RESPONSE' && Array.isArray(step.tool_calls)) {
      for (const tc of step.tool_calls) {
        if ((tc?.name === 'send_message' || tc?.name === 'finish') && tc.args) {
          sendMessageIndex = i;
          for (const val of Object.values(tc.args)) {
            if (typeof val === 'string') {
              for (const p of extractImagePathsFromText(val)) {
                if (!reportedPaths.includes(p)) reportedPaths.push(p);
              }
            }
          }
        }
      }
    }
  }

  const sendSettled = sendMessageIndex >= 0
    && lines.slice(sendMessageIndex + 1).some(step => step.status === 'DONE');
  return { done: terminalError || sendSettled, reportedPaths };
}

/**
 * In agy 1.5.9, `session/prompt` resolves when the main agent spawns the built-in
 * `image-generator` subagent, while the subagent continues running in the live `agy`
 * process and wakes the main session via `send_message` upon completion.
 */
export async function awaitAntigravityImageSubagents(options: {
  brainRoot: string | undefined;
  sessionId: string;
  preTurnLineCount: number;
  isCancelled: () => boolean;
  onActivity?: () => void;
  timeoutMs?: number;
}): Promise<SubagentWaitOutcome> {
  const { brainRoot, sessionId, preTurnLineCount, isCancelled, onActivity, timeoutMs = DEFAULT_WAIT_MS } = options;
  const initialRoot = await readTranscriptLines(brainRoot, sessionId);
  const promptEndLineCount = initialRoot.length;
  const turnSlice = initialRoot.slice(preTurnLineCount);
  const subagentIds = extractSpawnedImageSubagentIds(turnSlice);
  if (!subagentIds.length) {
    return { subagentIds: [], reportedImagePaths: [], wakeUpText: '' };
  }

  const deadline = Date.now() + timeoutMs;
  let subagentsSettledAt: number | null = null;
  const reportedImagePaths: string[] = [];

  while (Date.now() < deadline && !isCancelled()) {
    onActivity?.();
    const rootLines = await readTranscriptLines(brainRoot, sessionId);
    const postTurnSlice = rootLines.slice(preTurnLineCount);

    let allSubagentsReportedToRoot = true;
    for (const subId of subagentIds) {
      const deliveredToRoot = postTurnSlice.some(
        step => step.type === 'SYSTEM_MESSAGE' && typeof step.content === 'string' && step.content.includes(`sender=${subId}`),
      );
      if (!deliveredToRoot) allSubagentsReportedToRoot = false;
    }

    let allSubagentsInternallyDone = true;
    for (const subId of subagentIds) {
      const subLines = await readTranscriptLines(brainRoot, subId);
      const status = inspectSubagentCompletion(subLines);
      for (const p of status.reportedPaths) {
        if (!reportedImagePaths.includes(p)) reportedImagePaths.push(p);
      }
      if (!status.done && !postTurnSlice.some(s => s.type === 'SYSTEM_MESSAGE' && s.content?.includes(`sender=${subId}`))) {
        allSubagentsInternallyDone = false;
      }
    }

    // Check if root has received all subagent messages AND finished its final wake-up PLANNER_RESPONSE.
    if (allSubagentsReportedToRoot) {
      let lastSystemIdx = -1;
      for (let i = preTurnLineCount; i < rootLines.length; i++) {
        if (rootLines[i].type === 'SYSTEM_MESSAGE') {
          lastSystemIdx = i;
          if (typeof rootLines[i].content === 'string') {
            for (const p of extractImagePathsFromText(rootLines[i].content!)) {
              if (!reportedImagePaths.includes(p)) reportedImagePaths.push(p);
            }
          }
        }
      }
      const postWakeSteps = lastSystemIdx >= 0 ? rootLines.slice(lastSystemIdx + 1) : [];
      const finalPlannerDone = postWakeSteps.length > 0
        && postWakeSteps[postWakeSteps.length - 1].type === 'PLANNER_RESPONSE'
        && postWakeSteps[postWakeSteps.length - 1].status === 'DONE'
        && !postWakeSteps[postWakeSteps.length - 1].tool_calls?.length;
      if (finalPlannerDone) {
        const wakeUpChunks = rootLines
          .slice(promptEndLineCount)
          .filter(step => step.type === 'PLANNER_RESPONSE' && typeof step.content === 'string' && step.content.trim())
          .map(step => step.content!.trim());
        return {
          subagentIds,
          reportedImagePaths,
          wakeUpText: wakeUpChunks.join('\n\n'),
        };
      }
    }

    if (allSubagentsInternallyDone) {
      subagentsSettledAt ??= Date.now();
      // Give the root agent up to 8s to finish its wake-up reply once all subagents have finished.
      if (Date.now() - subagentsSettledAt >= 8_000) {
        const wakeUpChunks = rootLines
          .slice(promptEndLineCount)
          .filter(step => step.type === 'PLANNER_RESPONSE' && typeof step.content === 'string' && step.content.trim())
          .map(step => step.content!.trim());
        return {
          subagentIds,
          reportedImagePaths,
          wakeUpText: wakeUpChunks.join('\n\n'),
        };
      }
    }

    await delay(POLL_MS);
  }

  return { subagentIds, reportedImagePaths, wakeUpText: '' };
}
