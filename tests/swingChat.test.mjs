import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SwingChat, approvalFor, chatEnvironment, claudeArguments } from '../electron/swingChat.mjs';

const state = { activeScreen: 'left', left: { drawings: [{}, {}] }, right: { drawings: [] }, savedSwings: { left: { label: 'Driver' } } };
const students = [{ studentId: 's1', name: 'Sam', swings: [{ swingId: 'v1', label: '7 iron' }] }];
const replies = { get_state: state, list_swings: students };
const dispatch = async (name) => replies[name] ?? { ok: true };

test('chat never passes on an API key or provider that would bill outside the subscription', () => {
  const env = chatEnvironment({ HOME: '/Users/me', PATH: '/bin', ANTHROPIC_API_KEY: 'x', ANTHROPIC_AUTH_TOKEN: 'x', ANTHROPIC_BASE_URL: 'x', CLAUDE_CODE_USE_BEDROCK: '1' });
  assert.equal(env.HOME, '/Users/me');
  assert.ok(!Object.keys(env).some((key) => key.startsWith('ANTHROPIC_') || key === 'CLAUDE_CODE_USE_BEDROCK'));
});

test('chat gives Claude the Swingstr commands and no built-in tools', () => {
  const args = claudeArguments({ mcpConfig: { mcpServers: {} } });
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.equal(args[args.indexOf('--allowedTools') + 1], 'mcp__swingstr');
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.ok(args.includes('--strict-mcp-config') && args.includes('--no-session-persistence'));
});

test('library writes, opened files and lost drawings need approval; looking and drawing do not', async () => {
  const ask = (name, args = {}) => approvalFor(name, args, dispatch);
  for (const name of ['get_state', 'get_frame', 'get_frames', 'draw_shape', 'playback', 'set_marker']) assert.equal(await ask(name), null);
  assert.match(await ask('create_student', { name: 'Lee' }), /Lee/);
  assert.match(await ask('update_student', { studentId: 's1', notes: 'Grip' }), /Sam[^]*notes: Grip/);
  assert.match(await ask('save_swing', { studentId: 's1', label: 'P7' }), /left video as "P7" for Sam/);
  assert.match(await ask('save_annotations'), /"Driver"/);
  assert.match(await ask('save_template', { name: 'Iron' }), /"Iron"/);
  assert.match(await ask('load_video', { side: 'right', url: 'https://x.test/a' }), /https:\/\/x\.test\/a/);
  assert.match(await ask('open_swing', { studentId: 's1', swingId: 'v1' }), /"7 iron" \(Sam\)[^]*clears 2 drawings/);
  assert.equal(await ask('open_swing', { side: 'right', studentId: 's1', swingId: 'v1' }), null);
  assert.match(await ask('apply_template', { name: 'Iron' }), /clears 2 drawings/);
  assert.equal(await ask('apply_template', { name: 'Iron', mode: 'add' }), null);
});

function chatWith(run) {
  const events = [];
  const chat = new SwingChat({ dispatch: run, emit: (event) => events.push(event), mcpConfig: {}, cwd: tmpdir() });
  chat.busy = true;
  return { chat, events };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

test('a command waits for approval and never runs when declined or stopped', async () => {
  const ran = [];
  const { chat, events } = chatWith(async (name, args) => { ran.push(name); return dispatch(name, args); });
  const declined = assert.rejects(chat.command('create_student', { name: 'Lee' }), /did not approve/);
  await tick();
  chat.answer(events.find((e) => e.type === 'approval').id, false);
  await declined;
  const stopped = assert.rejects(chat.command('create_student', { name: 'Lee' }));
  await tick();
  chat.reset();
  await stopped;
  await assert.rejects(chat.command('get_state', {}), /stopped/);
  assert.ok(!ran.includes('create_student'));

  chat.busy = true;
  const allowed = chat.command('create_student', { name: 'Lee' });
  await tick();
  chat.answer(events.filter((e) => e.type === 'approval').at(-1).id, true);
  assert.deepEqual(await allowed, { ok: true });
});

test('student contact details stay on the device and frames are capped', async () => {
  let width;
  const { chat } = chatWith(async (name, args) => {
    if (name === 'get_frame') width = args.maxWidth;
    return name === 'get_student' ? { name: 'Sam', email: 'a@b.test', phone: '1', notes: 'Grip' } : {};
  });
  assert.deepEqual(await chat.command('get_student', { studentId: 's1' }), { name: 'Sam', notes: 'Grip' });
  await chat.command('get_frame', {});
  assert.equal(width, 1600);
});

test('streams an answer from the process and explains a missing sign-in', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'swingstr-chat-'));
  const fake = path.join(directory, 'claude');
  await writeFile(fake, `#!${process.execPath}
const out = (m) => console.log(JSON.stringify(m));
let turn = 0;
require('readline').createInterface({ input: process.stdin }).on('line', () => {
  if (turn++ === 0) {
    out({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text' } } });
    out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'P4' } } });
    out({ type: 'result', is_error: false, result: 'P4' });
  } else {
    out({ type: 'assistant', error: 'authentication_failed', message: { content: [] } });
    out({ type: 'result', is_error: true, result: 'Not logged in' });
  }
});`);
  await chmod(fake, 0o755);
  const events = [];
  let finished;
  const chat = new SwingChat({ dispatch, mcpConfig: {}, cwd: directory, locate: () => fake, emit: (event) => { events.push(event); if (event.type === 'done') finished(); } });
  t.after(() => chat.reset());
  const ask = (text) => new Promise((resolve) => { finished = resolve; chat.send(text); });
  await ask('Which position?');
  assert.deepEqual(events.map((e) => e.type), ['text-start', 'text', 'done']);
  await ask('And now?');
  assert.match(events.find((e) => e.type === 'error').text, /not signed in/);

  const missing = new SwingChat({ dispatch, emit() {}, mcpConfig: {}, cwd: directory, locate: () => null });
  assert.throws(() => missing.send('Hi'), /not found/);
});
