import fs from 'fs';
import os from 'os';
import path from 'path';
import { antigravityAgentsDigest, antigravityMcpServers, antigravityMcpToolNames } from '../src/services/backends/antigravityMcp';
import type { McpServerConfig } from '../src/types';

const server = () => ({ name: 'cockpit-memory', command: 'node', args: ['scratch/stub.cjs'], env: [{ name: 'MEMORY_TOKEN', value: 'synthetic-private' }] });

test('tool admission copies only literal known application server identities without alias guessing', () => {
  expect(antigravityMcpToolNames([server()])).toEqual([]);
  expect(antigravityMcpToolNames([{ ...server(), name: 'agent-cockpit-memory' }])).toEqual([
    'mcp_agent-cockpit-memory_memory_search', 'mcp_agent-cockpit-memory_memory_note',
  ]);
  expect(antigravityMcpToolNames([{ ...server(), name: 'agent-cockpit-kb-search' }])).toContain('mcp_agent-cockpit-kb-search_search_topics');
  expect(antigravityMcpToolNames([{ ...server(), name: 'agent_cockpit_memory' }])).toEqual([]);
});

test('projects explicit stdio configuration and private array environment without mutating callers', () => {
  const input = [server()]; const result = antigravityMcpServers(input);
  expect(result).toEqual([{ ...server(), command: process.execPath }]);
  input[0].args.push('later'); input[0].env[0].value = 'changed';
  expect(result[0].args).toEqual(['scratch/stub.cjs']); expect(result[0].env![0].value).toBe('synthetic-private');
  expect(antigravityMcpServers()).toEqual([]);
  expect(antigravityMcpServers([{ ...server(), command: '/private/runtime/node', env: undefined }])[0])
    .toMatchObject({ command: '/private/runtime/node', env: [] });
});

test.each([
  null, Array.from({ length: 33 }, server), [server(), server()],
  [{ ...server(), name: '' }], [{ ...server(), name: 'name\n' }], [{ ...server(), command: 'node\0' }],
  [{ ...server(), command: 'bare-command' }],
  [{ ...server(), args: {} }], [{ ...server(), args: ['\0'] }], [{ ...server(), args: ['x'.repeat(16385)] }],
  [{ ...server(), env: {} }], [{ ...server(), env: [{ name: 'INVALID=NAME', value: 'synthetic-private' }] }],
  [{ ...server(), env: [{ name: 'AGENT_COCKPIT_ANTIGRAVITY_SCOPE', value: 'synthetic-private' }] }],
  [{ ...server(), env: [server().env[0], server().env[0]] }],
  [{ ...server(), env: [{ name: 'TOKEN', value: '\0' }] }],
  [{ ...server(), env: [{ name: 'TOKEN', value: 'x'.repeat(65537) }] }],
])('invalid MCP preflight is bounded and errors reveal no credentials (%#)', input => {
  expect(() => antigravityMcpServers(input as McpServerConfig[])).toThrow(/^Antigravity MCP/);
  try { antigravityMcpServers(input as McpServerConfig[]); } catch (error) { expect(String(error)).not.toContain('synthetic-private'); }
});

test('total payload bound is independent of per-field bounds', () => {
  expect(() => antigravityMcpServers(Array.from({ length: 20 }, (_, index) => ({ ...server(), name: `server-${index}`,
    env: [{ name: 'TOKEN', value: 'x'.repeat(65536) }] })))).toThrow('exceeds limits');
});

test('antigravityAgentsDigest hashes regular AGENTS.md updates and refuses symlinks or non-files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-agents-digest-'));
  try {
    expect(antigravityAgentsDigest(dir)).toBe('missing');
    const target = path.join(dir, 'AGENTS.md');
    fs.writeFileSync(target, '# V1\n');
    const v1 = antigravityAgentsDigest(dir);
    expect(v1).toMatch(/^[a-f0-9]{64}$/);
    expect(antigravityAgentsDigest(dir)).toBe(v1);
    fs.writeFileSync(target, '# V2\n');
    const v2 = antigravityAgentsDigest(dir);
    expect(v2).toMatch(/^[a-f0-9]{64}$/);
    expect(v2).not.toBe(v1);
    fs.unlinkSync(target);
    const outside = path.join(dir, 'outside.md');
    fs.writeFileSync(outside, 'secret');
    fs.symlinkSync(outside, target);
    expect(antigravityAgentsDigest(dir)).toMatch(/^nonregular:/);
    fs.unlinkSync(target);
    fs.mkdirSync(target);
    expect(antigravityAgentsDigest(dir)).toMatch(/^nonregular:/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
