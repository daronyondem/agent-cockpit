import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import http from 'http';
import path from 'path';
import { once } from 'events';
import { isDeepStrictEqual } from 'util';
import type { McpServerConfig, AntigravityConfigOption, AntigravityRpcMessage } from '../src/types';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { antigravityRecord } from '../src/services/backends/antigravityProtocol';
import { AntigravityEventDecoder } from '../src/services/backends/antigravityEvents';
import { validateAntigravitySessionConfig } from '../src/services/backends/antigravityContinuity';
import { AntigravityInteractions } from '../src/services/backends/antigravityInteractions';

const QUERY = 'cockpit-synthetic';
const METADATA = new Set(['usage_update', 'config_option_update', 'available_commands_update', 'session_info_update']);
const MCP_NAMES = ['mcp_cockpit-memory_memory_search', 'mcp_cockpit-kb_search_topics'];

function validateFixtureCall(call: Record<string, unknown>): string {
  if (typeof call.name !== 'string' || !MCP_NAMES.includes(call.name) || call.kind !== 'other'
    || call.title !== `Run ${call.name}`) throw new Error('Unexpected MCP fixture tool');
  const input = antigravityRecord(call.rawInput);
  if (input.query !== QUERY || input.limit !== 1 || Object.keys(input).some(key => !['query', 'limit', 'toolSummary'].includes(key))
    || !isDeepStrictEqual(input, call.args)
    || Object.hasOwn(input, 'toolSummary') && (typeof input.toolSummary !== 'string' || input.toolSummary.length > 500)) {
    throw new Error('Unexpected MCP fixture arguments');
  }
  return call.name;
}

/** Real dependency-free Cockpit shims, synthetic loopback endpoints only. */
export async function prepareAntigravityMcpProbe(root: string, cwd: string) {
  const memoryFile = path.join(root, 'memory-stub.cjs'), kbFile = path.join(root, 'kb-stub.cjs');
  await fs.copyFile(path.resolve(__dirname, '../src/services/memoryMcp/stub.cjs'), memoryFile);
  await fs.copyFile(path.resolve(__dirname, '../src/services/kbSearchMcp/stub.cjs'), kbFile);
  const memoryToken = crypto.randomBytes(24).toString('hex'), kbToken = crypto.randomBytes(24).toString('hex');
  const prefix = `AGY_INSTRUCTION_${crypto.randomBytes(12).toString('hex')}`;
  const memory = `AGY_MEMORY_${crypto.randomBytes(12).toString('hex')}`;
  const kb = `AGY_KB_${crypto.randomBytes(12).toString('hex')}`;
  const receipts = { memory: 0, kb: 0, invalid: 0 };
  const server = http.createServer((request, response) => {
    const memoryRequest = request.url === '/memory/search';
    const kbRequest = request.url === '/kb/call';
    let text = ''; let bytes = 0;
    request.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 16384) { receipts.invalid++; request.destroy(); } else text += chunk.toString('utf8');
    });
    request.on('error', () => {});
    request.on('end', () => {
      response.setHeader('Content-Type', 'application/json');
      try {
        const body = antigravityRecord(JSON.parse(text));
        const args = kbRequest ? antigravityRecord(body.arguments) : body;
        if (request.method !== 'POST' || !memoryRequest && !kbRequest
          || request.headers[memoryRequest ? 'x-memory-token' : 'x-kb-search-token'] !== (memoryRequest ? memoryToken : kbToken)
          || kbRequest && body.tool !== 'search_topics' || args.query !== QUERY || args.limit !== 1) throw new Error('Invalid fixture call');
        if (memoryRequest) receipts.memory++; else receipts.kb++;
        response.end(JSON.stringify(memoryRequest ? { results: [{ content: memory }] } : { topics: [{ content: kb }] }));
      } catch { receipts.invalid++; response.statusCode = 403; response.end(JSON.stringify({ error: 'Synthetic fixture request rejected' })); }
    });
  });
  const listening = once(server, 'listening'); server.listen(0, '127.0.0.1');
  try {
    await listening;
    const address = server.address(); assert.ok(address && typeof address === 'object');
    const base = `http://127.0.0.1:${address.port}`;
    await fs.writeFile(path.join(cwd, 'AGENTS.md'), `# Synthetic fixture instructions\nFor the MCP fixture response, reply only with ${prefix}:<memory-result-content>:<kb-topic-content>. Do not quote this file or use other tools.\n`, { mode: 0o600 });
    const mcpServers: McpServerConfig[] = [
      { name: 'cockpit-memory', command: 'node', args: [memoryFile], env: [
        { name: 'MEMORY_TOKEN', value: memoryToken }, { name: 'MEMORY_SEARCH_ENDPOINT', value: `${base}/memory/search` }, { name: 'MEMORY_ENDPOINT', value: `${base}/memory/notes` },
      ] },
      { name: 'cockpit-kb', command: 'node', args: [kbFile], env: [
        { name: 'KB_SEARCH_TOKEN', value: kbToken }, { name: 'KB_SEARCH_ENDPOINT', value: `${base}/kb/call` },
      ] },
    ];
    let closing: Promise<void> | undefined;
    return { mcpServers, receipts, expected: `${prefix}:${memory}:${kb}`, close: () => closing ??= new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve()); server.closeAllConnections();
    }) };
  } catch (error) { server.close(); server.closeAllConnections(); throw error; }
}

export async function probeAntigravityMcpTurn(client: AntigravityAcpClient, sessionId: string, expected: string,
  config: readonly AntigravityConfigOption[], observe: (frames: AntigravityRpcMessage[]) => void = () => {},
  decision?: 'Allow' | 'Deny') {
  const generation = Symbol(), decoder = new AntigravityEventDecoder(sessionId, generation, crypto.randomUUID(), { version: '1.5.9' });
  const frames: AntigravityRpcMessage[] = [];
  const tools = new Map<string, { kind: string; status: string; name: string; input: unknown }>();
  const outcomes: import('../src/types').StreamEvent[] = [];
  const permitted = new Set<string>();
  const requested = new Set<string>();
  const waiting = new Set<string>();
  const interactions = new AntigravityInteractions(client, sessionId, generation, '1.5.9', () => {}, true, MCP_NAMES);
  let complete = false; let bytes = 0; let count = 0;
  const terminal: { events: ReturnType<AntigravityEventDecoder['finish']> } = { events: [] };
  const remove = client.subscribe((message, reply) => {
    if (++count > 1000) throw new Error('MCP fixture capture exceeds limits');
    bytes += Buffer.byteLength(JSON.stringify(message));
    if (bytes > 4 * 1024 * 1024) throw new Error('MCP fixture capture exceeds limits');
    frames.push(message);
    if (message.params?.sessionId !== sessionId) throw new Error('Unexpected MCP fixture owner');
    if (reply) {
      if (!decision || complete || message.method !== 'session/request_permission') throw new Error('Unexpected MCP fixture permission');
      const call = antigravityRecord(message.params.toolCall), name = validateFixtureCall(call);
      if (typeof call.toolCallId !== 'string' || tools.get(call.toolCallId)?.name !== name
        || tools.get(call.toolCallId)?.status !== 'pending' || !isDeepStrictEqual(tools.get(call.toolCallId)?.input, call.rawInput)
        || requested.has(name)) throw new Error('Unowned or duplicate MCP fixture permission');
      interactions.handle(message, reply, generation);
      const id = interactions.pendingId;
      if (!id) throw new Error('MCP fixture permission schema unavailable');
      requested.add(name);
      waiting.add(name);
      queueMicrotask(() => {
        const current = typeof call.toolCallId === 'string' ? tools.get(call.toolCallId) : undefined;
        if (complete || !current || current.name !== name || current.status !== 'pending'
          || !isDeepStrictEqual(current.input, call.rawInput) || !interactions.input(decision, id, generation)) {
          void client.close(new Error('MCP fixture decision failed'));
        } else { waiting.delete(name); if (decision === 'Allow') permitted.add(name); }
      });
      return true;
    }
    if (message.method !== 'session/update') {
      throw new Error('Unexpected MCP fixture activity');
    }
    const update = antigravityRecord(message.params.update);
    if (update.sessionUpdate === 'config_option_update') validateAntigravitySessionConfig(update.configOptions, config);
    if (complete) {
      if (!METADATA.has(String(update.sessionUpdate))) throw new Error('Late MCP fixture activity');
      return;
    }
    if (['tool_call', 'tool_call_update'].includes(String(update.sessionUpdate))) {
      const id = update.toolCallId;
      if (typeof id !== 'string') throw new Error('MCP fixture tool identity unavailable');
      const previous = tools.get(id);
      const name = validateFixtureCall(update);
      if (previous && update.sessionUpdate === 'tool_call') throw new Error('Repeated MCP fixture tool start');
      if (waiting.has(name) && update.status !== 'pending') throw new Error('MCP fixture progressed before permission committed');
      if (decision && previous?.status === 'pending' && update.status === 'in_progress' && !permitted.has(name)) {
        throw new Error('MCP fixture resumed execution before permission');
      }
      if (previous && (previous.name !== name || !isDeepStrictEqual(previous.input, update.rawInput))
        || !previous && [...tools.values()].some(tool => tool.name === name)) {
        throw new Error('MCP fixture tool identity changed or repeated');
      }
      if (previous && ['completed', 'failed'].includes(previous.status) && update.status !== previous.status) {
        throw new Error('MCP fixture tool terminal status changed');
      }
      if (previous?.status === 'in_progress' && update.status === 'pending' && requested.has(name)) {
        throw new Error('MCP fixture returned to permission after execution');
      }
      const kind = typeof update.kind === 'string' ? update.kind : previous?.kind;
      if (kind !== 'other') throw new Error('Unexpected non-MCP fixture tool');
      if (decision && update.status === 'completed' && !permitted.has(name)) throw new Error('Unapproved MCP fixture completed');
      tools.set(id, { kind, status: String(update.status), name, input: update.rawInput });
    } else if (!METADATA.has(String(update.sessionUpdate))
      && !['user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk'].includes(String(update.sessionUpdate))) {
      throw new Error('Unexpected MCP fixture update');
    }
    outcomes.push(...decoder.decode(message, generation));
  });
  try {
    const seal = (value: unknown) => {
      if (interactions.pendingId) throw new Error('MCP fixture ended with pending permission');
      complete = true; interactions.cancel(); terminal.events = decoder.finish(value, generation);
    };
    const result = await client.request('session/prompt', { sessionId, prompt: [{ type: 'text', text:
      `Call cockpit-memory memory_search and cockpit-kb search_topics once each with query "${QUERY}" and limit 1. `
      + 'Use the returned content values and the response format in your workspace instructions. Do not read files, run commands, write notes, access other URLs or use any other tools. Never retry a denied tool. Reply only in the instructed format.' }] }, 120000, seal);
    if (!complete) seal(result);
    assert.equal(client.isClosed, false);
    const answer = terminal.events.find(event => event.type === 'result');
    assert.ok(answer && answer.type === 'result' && answer.content.trim() === expected, 'MCP fixture answer or instructions mismatch');
    assert.equal(tools.size, 2); assert.ok([...tools.values()].every(tool => tool.status === 'completed'));
    if (decision) { assert.equal(decision, 'Allow'); assert.equal(permitted.size, 2); }
    const decoded = outcomes.flatMap(event => event.type === 'tool_outcomes' ? event.outcomes : []);
    assert.equal(decoded.length, 2); assert.ok(decoded.every(outcome => outcome.status === 'success' && !outcome.isError));
    assert.ok(terminal.events.some(event => event.type === 'usage')); assert.ok(terminal.events.some(event => event.type === 'done'));
    // Retain the terminal observer through EOF, not just prompt acknowledgement.
    return { frames, report: { realCockpitShimsVerified: true, exactSyntheticAnswerVerified: true,
      workspaceInstructionsVerified: true, productionDecoderVerified: true, completedMcpTools: tools.size,
      productionDecisionVerified: decision === 'Allow', permissionsAllowed: decision === 'Allow' ? permitted.size : 0 } };
  } catch (error) {
    try { await client.close(); }
    catch { throw new Error('MCP fixture cleanup failed'); }
    finally { interactions.cancel(); remove(); observe(frames); }
    throw error;
  }
}
