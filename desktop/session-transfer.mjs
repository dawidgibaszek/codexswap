import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { uuid } from './platform.mjs';

export async function readSessionMessages(server, threadId) {
  const messages = [];
  const cursors = new Set();
  let cursor;
  let size = 0;
  do {
    const page = await server.request('thread/turns/list', {
      threadId, limit: 12, sortDirection: 'asc', itemsView: 'summary', ...(cursor ? { cursor } : {}),
    });
    if (!Array.isArray(page?.data)) throw new Error('CODEX_REQUEST_FAILED');
    for (const turn of page.data) {
      for (const item of Array.isArray(turn?.items) ? turn.items : []) {
        const user = item?.type === 'userMessage';
        const parts = user && Array.isArray(item.content)
          ? item.content.filter((part) => part?.type === 'text').map((part) => part.text)
          : item?.type === 'agentMessage' ? [item.text] : [];
        const text = parts.filter((part) => typeof part === 'string').join('\n')
          .replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu, '');
        if (!text.trim()) continue;
        size += Buffer.byteLength(text) + 128;
        if (size > 8 * 1024 * 1024) throw new Error('SESSION_HISTORY_TOO_LARGE');
        messages.push({ role: user ? 'user' : 'assistant', text });
      }
    }
    cursor = page.nextCursor;
    if (cursor) {
      if (typeof cursor !== 'string' || cursor.length > 8192 || cursors.has(cursor)) throw new Error('CODEX_REQUEST_FAILED');
      cursors.add(cursor);
      if (cursors.size > 512) throw new Error('SESSION_HISTORY_TOO_LARGE');
    }
  } while (cursor);
  if (!messages.length) throw new Error('SESSION_CONTEXT_EMPTY');
  return messages;
}

export async function forkSession(server, home, project, messages, title) {
  const staging = await mkdtemp(path.join(home, 'session-import-'));
  const id = randomUUID();
  const timestamp = new Date().toISOString();
  const file = path.join(staging, 'rollout-' + timestamp.slice(0, 19).replaceAll(':', '-') + '-' + id + '.jsonl');
  try {
    // Codex 0.172 can copy a legacy rollout into a native thread with its own identity.
    const rows = [{ timestamp, type: 'session_meta', payload: {
      id, session_id: id, timestamp, cwd: project, source: 'cli', model_provider: 'openai',
      originator: 'codex', cli_version: '0.172.0',
    } }];
    for (const { role, text } of messages) {
      const user = role === 'user';
      rows.push({ timestamp, type: 'response_item', payload: {
        type: 'message', role, content: [{ type: user ? 'input_text' : 'output_text', text }],
      } });
      rows.push({ timestamp, type: 'event_msg', payload: user
        ? { type: 'user_message', message: text, kind: 'plain' }
        : { type: 'agent_message', message: text } });
    }
    await writeFile(file, rows.map((row) => JSON.stringify(row)).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
    const result = await server.request('thread/fork', { threadId: id, path: file, cwd: project, excludeTurns: true });
    const threadId = result?.thread?.id;
    if (!uuid.test(threadId) || threadId === id) throw new Error('CODEX_REQUEST_FAILED');
    if (title) await server.request('thread/name/set', { threadId, name: title }).catch(() => {});
    return threadId;
  } finally {
    await rm(file, { force: true });
    await rmdir(staging);
  }
}
