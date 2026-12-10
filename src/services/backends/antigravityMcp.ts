import type { McpServerConfig } from '../../types';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { ANTIGRAVITY_PROCESS_SCOPE_ENV } from './antigravityProcess';

const MAX_AGENTS_MD_BYTES = 1024 * 1024;
const NOFOLLOW = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);

/** Passive bounded digest of <cwd>/AGENTS.md without following symlinks. */
export function antigravityAgentsDigest(cwd: string): string {
  const target = path.join(cwd, 'AGENTS.md');
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return 'missing';
    return 'unreadable';
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_AGENTS_MD_BYTES) {
    return `nonregular:${stat.mode}:${stat.size}`;
  }
  let fd: number | undefined;
  try {
    fd = fs.openSync(target, NOFOLLOW);
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.size > MAX_AGENTS_MD_BYTES) {
      return `nonregular:${opened.mode}:${opened.size}`;
    }
    const bytes = fs.readFileSync(fd);
    return crypto.createHash('sha256').update(bytes).digest('hex');
  } catch {
    return 'unreadable';
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

const text = (value: unknown, limit: number, empty = false): value is string => typeof value === 'string'
  && (empty || value.length > 0) && Buffer.byteLength(value) <= limit && !value.includes('\0');

/** Explicit app-owned stdio definitions only; no files, discovery or launch. */
export function antigravityMcpServers(servers: readonly McpServerConfig[] = []): McpServerConfig[] {
  if (!Array.isArray(servers) || servers.length > 32) throw new Error('Antigravity MCP configuration is invalid');
  const names = new Set<string>();
  const result = servers.map((server: McpServerConfig) => {
    if (!server || !text(server.name, 200) || /[\x00-\x1f\x7f]/.test(server.name) || names.has(server.name)
      || !text(server.command, 4096) || server.command !== 'node' && !path.isAbsolute(server.command)
      || !Array.isArray(server.args) || server.args.length > 100
      || !server.args.every(value => text(value, 16384, true))
      || server.env !== undefined && (!Array.isArray(server.env) || server.env.length > 100)) {
      throw new Error('Antigravity MCP configuration is invalid');
    }
    names.add(server.name);
    const variables = new Set<string>();
    const env = (server.env || []).map(variable => {
      if (!variable || !text(variable.name, 200) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable.name)
        || variables.has(variable.name) || variable.name === ANTIGRAVITY_PROCESS_SCOPE_ENV
        || !text(variable.value, 65536, true)) throw new Error('Antigravity MCP environment is invalid');
      variables.add(variable.name);
      return { name: variable.name, value: variable.value };
    });
    return { name: server.name, command: server.command === 'node' ? process.execPath : server.command,
      args: [...server.args], env };
  });
  if (Buffer.byteLength(JSON.stringify(result)) > 1024 * 1024) throw new Error('Antigravity MCP configuration exceeds limits');
  return result;
}

/** Literal current Cockpit tool names; server titles cannot confer authority. */
export function antigravityMcpToolNames(servers: readonly McpServerConfig[]): string[] {
  return servers.flatMap(server => {
    const tools = server.name === 'agent-cockpit-memory' ? ['memory_search', 'memory_note']
      : server.name === 'agent-cockpit-kb-search' ? ['search_topics', 'get_topic', 'find_similar_topics', 'find_unconnected_similar',
        'get_topic_neighborhood', 'search_entries', 'list_documents', 'get_document_structure', 'get_source_range', 'kb_ingest'] : [];
    return tools.map(name => `mcp_${server.name}_${name}`);
  });
}
