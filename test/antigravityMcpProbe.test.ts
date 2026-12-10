import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import type { ChildProcess } from 'child_process';
import { EventEmitter, once } from 'events';
import { PassThrough } from 'stream';
import { prepareAntigravityMcpProbe, probeAntigravityMcpTurn } from '../scripts/antigravityMcpProbe';
import { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { antigravityMcpServers } from '../src/services/backends/antigravityMcp';

const config = [{ id: 'model', currentValue: 'native', options: [{ value: 'native', name: 'Native' }] },
  { id: 'mode', currentValue: 'default', options: [{ value: 'default', name: 'Default' }] }];

test('real copied Cockpit shims reach only synthetic loopback fixture with exact env tokens', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-mcp-fixture-'));
  let fixture: Awaited<ReturnType<typeof prepareAntigravityMcpProbe>> | undefined;
  try {
    fixture = await prepareAntigravityMcpProbe(root, root);
    const instruction = await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8');
    expect(instruction).toContain(fixture.expected.split(':')[0]);
    for (const server of antigravityMcpServers(fixture.mcpServers)) {
      const child = spawn(server.command, server.args, { env: Object.fromEntries(server.env!.map(variable => [variable.name, variable.value])), stdio: ['pipe', 'pipe', 'pipe'] });
      const ended = once(child, 'close');
      const timer = setTimeout(() => child.kill(), 2000);
      let text = ''; const output = new Promise<object>((resolve, reject) => {
        child.on('close', () => reject(new Error('Synthetic shim closed before response')));
        child.stdout.on('data', (chunk: Buffer) => { text += chunk.toString(); if (text.includes('\n')) resolve(JSON.parse(text.split('\n')[0])); });
      });
      try {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
          name: server.name === 'cockpit-memory' ? 'memory_search' : 'search_topics', arguments: { query: 'cockpit-synthetic', limit: 1 },
        } }) + '\n');
        const result = await output;
        expect(result).toMatchObject({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text' }] } });
        expect(JSON.stringify(result)).toContain(fixture.expected.split(':')[server.name === 'cockpit-memory' ? 1 : 2]);
      } finally { child.stdin.end(); await ended; clearTimeout(timer); }
    }
    expect(fixture.receipts).toEqual({ memory: 1, kb: 1, invalid: 0 });
    const closing = fixture.close(); expect(fixture.close()).toBe(closing); await closing;
  } finally { await fixture?.close(); await fs.rm(root, { recursive: true, force: true }); }
});

function transport(kind: string) {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, async () => {});
  const requests: Array<{ method: string; params: { prompt: Array<{ text: string }> } }> = [];
  const frame = (update: object, sessionId = 'native') => JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } }) + '\n';
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString()); requests.push(request);
    queueMicrotask(() => {
      let output = '';
      if (kind === 'foreign') output += frame({ sessionUpdate: 'usage_update' }, 'foreign');
      if (kind === 'permission') output += JSON.stringify({ jsonrpc: '2.0', id: 'callback', method: 'session/request_permission', params: {} }) + '\n';
      if (kind === 'flood') for (let index = 0; index < 1001; index++) output += frame({ sessionUpdate: 'usage_update' });
      if (kind === 'oversize') output += frame({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'x'.repeat(4 * 1024 * 1024) } });
      if (kind === 'config') output += frame({ sessionUpdate: 'config_option_update', configOptions: [] });
      for (const id of ['memory', 'kb']) output += frame({ sessionUpdate: 'tool_call', toolCallId: id,
        name: id === 'memory' ? 'mcp_cockpit-memory_memory_search' : 'mcp_cockpit-kb_search_topics',
        title: `Run ${id === 'memory' ? 'mcp_cockpit-memory_memory_search' : 'mcp_cockpit-kb_search_topics'}`,
        rawInput: { query: 'cockpit-synthetic', limit: 1 }, args: { query: 'cockpit-synthetic', limit: 1 },
        kind: kind === 'shell' ? 'execute' : 'other', status: kind === 'incomplete' ? 'in_progress'
          : ['failed', 'failed-then-completed'].includes(kind) ? 'failed' : 'completed' });
      if (['failed-then-completed', 'completed-then-failed'].includes(kind)) {
        for (const id of ['memory', 'kb']) output += frame({ sessionUpdate: 'tool_call_update', toolCallId: id,
          name: id === 'memory' ? 'mcp_cockpit-memory_memory_search' : 'mcp_cockpit-kb_search_topics', kind: 'other',
          title: `Run ${id === 'memory' ? 'mcp_cockpit-memory_memory_search' : 'mcp_cockpit-kb_search_topics'}`,
          rawInput: { query: 'cockpit-synthetic', limit: 1 }, args: { query: 'cockpit-synthetic', limit: 1 },
          status: kind === 'failed-then-completed' ? 'completed' : 'failed' });
      }
      output += frame({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: kind === 'wrong' ? 'wrong' : 'EXPECTED' } });
      output += JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { stopReason: kind === 'cancelled' ? 'cancelled' : 'end_turn',
        usage: { inputTokens: 1, outputTokens: 1, thoughtTokens: 0, cachedReadTokens: 0, cachedWriteTokens: 0, totalTokens: 2 } } }) + '\n';
      if (kind === 'late-text') output += frame({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'late' } });
      if (kind === 'late-tool') output += frame({ sessionUpdate: 'tool_call', toolCallId: 'late', kind: 'other', status: 'completed' });
      if (kind === 'late-config') output += frame({ sessionUpdate: 'config_option_update', configOptions: [] });
      if (kind === 'late-metadata') output += frame({ sessionUpdate: 'usage_update', used: 2, size: 10 });
      child.stdout.write(output);
    });
  });
  return { client, requests };
}

test('MCP turn seals real transport response before same-burst metadata and never includes nonce in prompt', async () => {
  const fixture = transport('late-metadata');
  try {
    const result = await probeAntigravityMcpTurn(fixture.client, 'native', 'EXPECTED', config);
    expect(result.report).toMatchObject({ productionDecoderVerified: true, workspaceInstructionsVerified: true, completedMcpTools: 2 });
    expect(fixture.requests).toHaveLength(1); expect(fixture.requests[0].params.prompt[0].text).not.toContain('EXPECTED');
    expect(JSON.stringify(result.report)).not.toContain('EXPECTED');
  } finally { await fixture.client.close(); }
});

test.each(['foreign', 'permission', 'flood', 'oversize', 'config', 'shell', 'incomplete', 'wrong', 'cancelled', 'late-text', 'late-tool', 'late-config',
  'failed', 'failed-then-completed', 'completed-then-failed'])('invalid or late MCP probe never passes or retries (%s)', async kind => {
  const fixture = transport(kind);
  try { await expect(probeAntigravityMcpTurn(fixture.client, 'native', 'EXPECTED', config)).rejects.toThrow(); expect(fixture.requests).toHaveLength(1); }
  finally { await fixture.client.close(); }
});

test.each([false, true])('assertion failure awaits cleanup before diagnostic callback and preserves cleanup rejection (%s)', async cleanupFails => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  let release!: () => void; const drain = new Promise<void>(resolve => { release = resolve; });
  const cleanup = jest.fn(async () => { await drain; if (cleanupFails) throw new Error('private details'); });
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, cleanup);
  const observe = jest.fn();
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString());
    queueMicrotask(() => child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { stopReason: 'end_turn',
      usage: { inputTokens: 1, outputTokens: 0, cachedReadTokens: 0, cachedWriteTokens: 0, thoughtTokens: 0, totalTokens: 1 } } }) + '\n'));
  });
  const pending = probeAntigravityMcpTurn(client, 'native', 'EXPECTED', config, observe);
  const rejected = expect(pending).rejects.toThrow(cleanupFails ? 'MCP fixture cleanup failed' : 'answer or instructions mismatch');
  await new Promise(resolve => setImmediate(resolve));
  expect(client.isClosed).toBe(true); expect(cleanup).toHaveBeenCalledTimes(1); expect(observe).not.toHaveBeenCalled();
  release(); await rejected; expect(observe).toHaveBeenCalledTimes(1);
});

function permissionTransport(kind: string) {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const cleanup = jest.fn(async () => {});
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, cleanup);
  const writes: Record<string, unknown>[] = [];
  const frame = (update: object) => JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'native', update } }) + '\n';
  let promptId: number; let position = 0;
  const call = () => {
    const name = position === 0 ? 'mcp_cockpit-memory_memory_search' : 'mcp_cockpit-kb_search_topics';
    const input = { query: 'cockpit-synthetic', limit: 1, toolSummary: 'Synthetic search' };
    return { sessionUpdate: 'tool_call', toolCallId: `native-${position}`, kind: 'other', name,
      title: `Run ${name}`, args: { ...input }, rawInput: { ...input }, status: 'pending' };
  };
  const result = () => JSON.stringify({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'end_turn',
    usage: { inputTokens: 1, outputTokens: 1, cachedReadTokens: 0, cachedWriteTokens: 0, thoughtTokens: 0, totalTokens: 2 } } }) + '\n';
  const requestPermission = () => {
    const observed = call();
    const permissionCall = { ...observed, args: { ...observed.args }, rawInput: { ...observed.rawInput } };
    if (kind === 'changed-summary') permissionCall.args.toolSummary = permissionCall.rawInput.toolSummary = 'Changed intent';
    if (kind === 'changed-query') permissionCall.args.query = permissionCall.rawInput.query = 'another';
    if (kind === 'changed-id') permissionCall.toolCallId = 'unobserved';
    if (kind === 'unadmitted') permissionCall.name = 'mcp_other_tool';
    const permission = JSON.stringify({ jsonrpc: '2.0', id: 'reverse', method: 'session/request_permission', params: {
      sessionId: 'native', toolCall: permissionCall, options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' },
        { optionId: 'deny', name: 'Deny', kind: 'reject_once' }],
    } }) + '\n';
    child.stdout.write((kind === 'unobserved' ? '' : kind === 'initial-announcement'
      ? frame({ ...observed, status: 'in_progress' }) + frame({ ...observed, sessionUpdate: 'tool_call_update' }) : frame(observed))
      + (kind === 'pre-request-execution' ? frame({ ...observed, sessionUpdate: 'tool_call_update', status: 'in_progress' })
        + frame({ ...observed, sessionUpdate: 'tool_call_update' }) : '') + permission
      + (kind === 'repeated-pending' ? frame(observed) : '')
      + (kind === 'early-completed' ? frame({ ...observed, sessionUpdate: 'tool_call_update', status: 'completed' }) : '')
      + (kind === 'early-in-progress' ? frame({ ...observed, sessionUpdate: 'tool_call_update', status: 'in_progress' }) : '')
      + (kind === 'early-failed' ? frame({ ...observed, sessionUpdate: 'tool_call_update', status: 'failed' }) : '')
      + (kind === 'premature-terminal' ? result() : ''));
  };
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString()); writes.push(request);
    queueMicrotask(() => {
      if (request.method === 'session/prompt') {
        promptId = request.id;
        if (kind === 'unapproved-completion') child.stdout.write(frame({ ...call(), status: 'completed' }) + result());
        else requestPermission();
      } else if (request.result) {
        const outcome = request.result.outcome;
        if (outcome.optionId !== 'allow') { child.stdout.write(frame({ ...call(), status: 'failed' }) + result()); return; }
        const completed = { ...call(), sessionUpdate: 'tool_call_update', status: 'completed' };
        if (kind === 'sparse-completion') child.stdout.write(frame({ sessionUpdate: 'tool_call_update', toolCallId: call().toolCallId, status: 'completed' }));
        if (kind === 'backwards-status') child.stdout.write(frame({ ...call(), sessionUpdate: 'tool_call_update', status: 'in_progress' })
          + frame({ ...call(), sessionUpdate: 'tool_call_update', status: 'pending' }));
        child.stdout.write(frame(completed)
          + (kind === 'reused-start' ? frame({ ...completed, sessionUpdate: 'tool_call' }) : ''));
        if (position++ === 0) requestPermission();
        else child.stdout.write(frame({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'EXPECTED' } }) + result());
      }
    });
  });
  return { client, cleanup, writes };
}

test.each(['success', 'initial-announcement'])('two native MCP callbacks require pending ownership and commit before completion (%s)', async kind => {
  const fixture = permissionTransport(kind);
  try {
    const result = await probeAntigravityMcpTurn(fixture.client, 'native', 'EXPECTED', config, undefined, 'Allow');
    expect(result.report).toMatchObject({ productionDecisionVerified: true, permissionsAllowed: 2, completedMcpTools: 2 });
    expect(fixture.writes).toHaveLength(3);
    expect(fixture.writes.slice(1)).toEqual(Array.from({ length: 2 }, () => ({ jsonrpc: '2.0', id: 'reverse',
      result: { outcome: { outcome: 'selected', optionId: 'allow' } } })));
  } finally { await fixture.client.close(); }
});

test.each(['changed-summary', 'changed-query', 'changed-id', 'unadmitted', 'unobserved', 'premature-terminal', 'unapproved-completion',
  'early-completed', 'early-in-progress', 'early-failed', 'repeated-pending', 'pre-request-execution'])('unsafe MCP research permission retires without approval (%s)', async kind => {
  const fixture = permissionTransport(kind);
  await expect(probeAntigravityMcpTurn(fixture.client, 'native', 'EXPECTED', config, undefined, 'Allow')).rejects.toThrow();
  expect(fixture.client.isClosed).toBe(true); expect(fixture.cleanup).toHaveBeenCalledTimes(1);
  expect(fixture.writes.filter(frame => Object.hasOwn(frame, 'result'))).toEqual([]);
});

test.each(['reused-start', 'backwards-status', 'sparse-completion'])('reused/backwards/sparse MCP tool never counts as once-only execution (%s)', async kind => {
  const fixture = permissionTransport(kind);
  await expect(probeAntigravityMcpTurn(fixture.client, 'native', 'EXPECTED', config, undefined, 'Allow')).rejects.toThrow();
  expect(fixture.cleanup).toHaveBeenCalledTimes(1);
  expect(fixture.writes.filter(frame => Object.hasOwn(frame, 'result'))).toHaveLength(1);
});

test('research Deny uses production decision ownership and never becomes workflow success', async () => {
  const fixture = permissionTransport('success');
  await expect(probeAntigravityMcpTurn(fixture.client, 'native', 'EXPECTED', config, undefined, 'Deny')).rejects.toThrow();
  expect(fixture.writes[1]).toMatchObject({ result: { outcome: { outcome: 'selected', optionId: 'deny' } } });
  expect(fixture.cleanup).toHaveBeenCalledTimes(1);
});
