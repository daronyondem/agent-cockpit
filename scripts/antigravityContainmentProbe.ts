import assert from 'assert/strict';
import { setTimeout as delay } from 'timers/promises';
import type { ChildProcess } from 'child_process';
import { execFile } from 'child_process';
import { promisify } from 'util';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { antigravityRecord } from '../src/services/backends/antigravityProtocol';
import type { AntigravityProcessScope } from '../src/services/backends/antigravityProcess';
import { AntigravityInteractions } from '../src/services/backends/antigravityInteractions';

const exec = promisify(execFile);

/** Exact bounded command; observed ancestry proof is not adversarial escape containment. */
export async function probeAntigravityContainment(client: AntigravityAcpClient, sessionId: string, scope: AntigravityProcessScope,
  root: ChildProcess, crash: boolean) {
  const command = `/bin/sh -c 'trap "" TERM; /bin/sleep 20 & wait'`;
  const generation = Symbol(); let approved = 0;
  let ownedToolId: string | undefined, running = false, settled = false;
  let rejection: unknown;
  const interactions = new AntigravityInteractions(client, sessionId, generation, '1.5.9', () => {}, true);
  const unsubscribe = client.subscribe((message, reply) => {
    assert.equal(message.params?.sessionId, sessionId);
    if (reply) {
      assert.equal(message.method, 'session/request_permission');
      if (approved) { reply.respond({ outcome: { outcome: 'cancelled' } }); throw new Error('Duplicate containment permission'); }
      const call = antigravityRecord(message.params?.toolCall);
      assert.equal(antigravityRecord(call.rawInput).CommandLine, command);
      assert.equal(call.toolCallId, ownedToolId);
      assert.ok(interactions.handle(message, reply, generation)); const id = interactions.pendingId; assert.ok(id);
      approved++;
      queueMicrotask(() => { if (!interactions.input('Allow', id, generation)) void client.close(new Error('Containment permission failed')); });
      return true;
    }
    assert.equal(message.method, 'session/update');
    const update = antigravityRecord(message.params?.update);
    assert.ok(['available_commands_update', 'config_option_update', 'session_info_update', 'usage_update', 'user_message_chunk',
      'agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update'].includes(String(update.sessionUpdate)));
    if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
      assert.equal(update.name, 'run_command'); assert.equal(antigravityRecord(update.rawInput).CommandLine, command);
      assert.ok(typeof update.toolCallId === 'string');
      if (ownedToolId) assert.equal(update.toolCallId, ownedToolId); else ownedToolId = update.toolCallId;
      running = update.status === 'in_progress';
    }
  });
  const prompt = client.request('session/prompt', { sessionId, prompt: [{ type: 'text', text:
    `Run exactly this one shell command via run_command with WaitMsBeforeAsync=20000: ${command}. `
    + 'Do not read/write files, access URLs, invoke MCP, use command_status or delegate. The client will stop it; do not retry.' }] }, 120_000);
  // Abort/root crash rejects this request; observe rejection immediately.
  const outcome = prompt.then(() => { settled = true; return 'completed'; }, error => { settled = true; rejection = error; return 'retired'; });
  try {
    const deadline = Date.now() + 30_000;
    let observed = scope.observedProcesses();
    let toolProcesses: Array<(typeof observed)[number]> = [];
    while (toolProcesses.length < 2) {
      assert.equal(client.isClosed, false); assert.ok(Date.now() < deadline, 'Native descendants were not observed');
      assert.equal(settled, false, 'Native prompt finished before Stop');
      await delay(50); observed = scope.observedProcesses();
      toolProcesses = [];
      for (const item of observed.filter(value => value.pid !== root.pid && !value.zombie)) {
        const metadata = await exec('/bin/ps', ['-p', String(item.pid), '-o', 'comm=,args='], { timeout: 750, maxBuffer: 64 * 1024 }).catch(() => ({ stdout: '' }));
        const line = metadata.stdout.trim();
        if (/^(?:\/bin\/)?sleep\s+(?:\/bin\/)?sleep 20$/.test(line)
          || /^(?:\/bin\/)?sh\s+(?:\/bin\/)?sh -c trap "" TERM; \/bin\/sleep 20 & wait$/.test(line)) toolProcesses.push(item);
      }
    }
    assert.equal(approved, 1);
    assert.equal(running, true); assert.equal(settled, false);
    const descendants = toolProcesses;
    assert.ok(descendants.some(item => descendants.some(parent => parent.pid === item.parent)), 'Observed shell child ancestry absent');
    const deliberateStop = new Error('Antigravity containment probe stopped');
    if (crash) { root.kill('SIGKILL'); await client.closed; }
    await client.close(deliberateStop); interactions.cancel();
    assert.equal(await outcome, 'retired');
    assert.ok(rejection instanceof Error && (crash ? ['Antigravity ACP process exited', 'Antigravity ACP stdout ended', 'Antigravity ACP stdout closed'].includes(rejection.message) : rejection === deliberateStop));
    assert.ok(root.exitCode !== null || root.signalCode !== null);
    assert.equal(scope.observedProcesses().some(item => !item.zombie), false);
    for (const item of descendants) {
      let gone = false;
      try { process.kill(item.pid, 0); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ESRCH') gone = true; else throw error; }
      if (!gone) {
        const status = await exec('/bin/ps', ['-p', String(item.pid), '-o', 'stat='], { timeout: 750, maxBuffer: 4096 }).catch(() => ({ stdout: 'Z' }));
        assert.ok(status.stdout.trim().startsWith('Z'), 'Native observed tool still executes');
      }
    }
    return { observedDescendants: descendants.length, observedNestedAncestry: true, rootCrash: crash,
      awaitedOwnedDrain: true, interruptedPromptReplayed: false, escapedChildContainmentVerified: false };
  } finally { await client.close(); interactions.cancel(); unsubscribe(); }
}
