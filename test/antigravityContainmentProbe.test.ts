jest.mock('child_process', () => ({ ...jest.requireActual('child_process'), execFile: jest.fn((_command, args, _options, callback) => {
  if (args.includes('103')) { callback(Object.assign(new Error('ps exited 1'), { code: 1 })); return; }
  callback(null, { stdout: args.includes('comm=,args=') ? args.includes('101')
    ? 'sh /bin/sh -c trap "" TERM; /bin/sleep 20 & wait' : 'sleep /bin/sleep 20' : 'Z' });
}) }));
import { probeAntigravityContainment } from '../scripts/antigravityContainmentProbe';
import type { ChildProcess } from 'child_process';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import type { AntigravityProcessScope } from '../src/services/backends/antigravityProcess';
import type { AntigravityReply, AntigravityRpcMessage } from '../src/types';

test.each(['stop', 'root-crash', 'unrelated-error', 'duplicate-permission'])('containment probe verifies %s without certifying unrelated failure', async kind => {
  let listener!: (message: AntigravityRpcMessage, reply?: AntigravityReply) => boolean | void;
  let reject!: (value: Error) => void; let stopped = false;
  const command = `/bin/sh -c 'trap "" TERM; /bin/sleep 20 & wait'`;
  const root = { pid: 100, exitCode: null as number | null, signalCode: null, kill: jest.fn() };
  let finishClosed!: () => void;
  const closed = new Promise<void>(resolve => { finishClosed = resolve; });
  const native = { isClosed: false, closed, subscribe: (value: typeof listener) => { listener = value; return jest.fn(); },
    request: jest.fn(() => {
      const tool = { toolCallId: 'tool', name: 'run_command', kind: 'execute', status: 'pending', title: command, rawInput: { CommandLine: command } };
      listener({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session', update: { ...tool, sessionUpdate: 'tool_call' } } });
      listener({ jsonrpc: '2.0', id: '1', method: 'session/request_permission', params: { sessionId: 'session', toolCall: tool,
        options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }] } }, { id: '1', respond: () => true, reject: () => true });
      listener({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session', update: { ...tool, sessionUpdate: 'tool_call_update', status: 'in_progress' } } });
      return new Promise((_resolve, rejected) => {
        reject = rejected;
        queueMicrotask(() => {
          if (kind === 'unrelated-error') reject(new Error('unrelated native rejection'));
          if (kind === 'duplicate-permission') {
            try { listener({ jsonrpc: '2.0', id: '2', method: 'session/request_permission', params: { sessionId: 'session', toolCall: tool } }, { id: '2', respond: () => true, reject: () => true }); }
            catch (error) { native.isClosed = true; reject(error as Error); }
          }
        });
      });
    }), close: jest.fn(async (reason?: Error) => { if (!stopped) { stopped = true; native.isClosed = true; root.exitCode = 1; reject(reason!); finishClosed(); } }) };
  root.kill.mockImplementation(() => { stopped = true; native.isClosed = true; root.exitCode = 1; reject(new Error('Antigravity ACP process exited')); finishClosed(); return true; });
  const scope = { observedProcesses: () => stopped ? [] : [{ pid: 100, parent: 1, zombie: false }, { pid: 103, parent: 100, zombie: false }, { pid: 101, parent: 100, zombie: false }, { pid: 102, parent: 101, zombie: false }] };
  const kill = jest.spyOn(process, 'kill').mockImplementation(() => { throw Object.assign(new Error(), { code: 'ESRCH' }); });
  try {
    const pending = probeAntigravityContainment(native as unknown as AntigravityAcpClient, 'session', scope as unknown as AntigravityProcessScope, root as unknown as ChildProcess, kind === 'root-crash');
    if (['unrelated-error', 'duplicate-permission'].includes(kind)) await expect(pending).rejects.toThrow();
    else {
      const report = await pending; expect(report.awaitedOwnedDrain).toBe(true); expect(report.escapedChildContainmentVerified).toBe(false);
      expect(report.rootCrash).toBe(kind === 'root-crash');
    }
  } finally { kill.mockRestore(); }
});
