// The locks. Claude Code calls them before an action, so they do not depend on the memory of the AI.
import fs from 'node:fs';
import path from 'node:path';
import { RaizError } from './util.mjs';
import { INBOX, listIdeas, readPlan, trashWarning } from './inbox.mjs';
import { isOpen, markOpen, markShown } from './state.mjs';
import { harmsInbox, simplePath } from './shell.mjs';
import { readSettings } from './setup.mjs';

const ID = 'raiz-de-conhecimento';
const SHELLS = ['Bash', 'PowerShell', 'Monitor'];
const FILE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
const AGENTS = ['Agent', 'Task'];
const SORT = /raiz\.mjs["']?\s+inbox\s+sort(?=\s|$)/;
const REFUSAL = 'The AI can only add ideas to the inbox, with "raiz.mjs inbox add". Only "raiz.mjs inbox sort" takes ideas out, after a yes from the user. The complete library cannot be deleted or moved by the AI. If the user wants that, ask the user to do it in Windows Explorer or in a terminal.';
const ONE_AGENT = 'The library works with one agent only. Do not start a subagent for this work: do it in this conversation.';

const TEXT = {
  pt: {
    open: 'Usar a Raiz de Conhecimento nesta conversa?',
    request: 'Pedido',
    sort: (n) => `Organizar ${n} ${n === 1 ? 'ideia' : 'ideias'} da caixa de entrada?`,
    ai: 'IA',
    by: (who, writer) => (who === writer ? who : `${who}, texto ${writer === 'IA' ? 'da IA' : `de ${writer}`}`),
    root: (s) => `Raiz ${s.root}`,
    project: (s) => `projeto: ${s.file}`,
    trash: (s) => `lixeira: ${s.reason}`,
    staying: (n) => `Ficam na caixa: ${n}`,
  },
  en: {
    open: 'Use Raiz de Conhecimento in this conversation?',
    request: 'Request',
    sort: (n) => `Sort ${n} ${n === 1 ? 'idea' : 'ideas'} of the inbox?`,
    ai: 'AI',
    by: (who, writer) => (who === writer ? who : `${who}, text by ${writer}`),
    root: (s) => `root ${s.root}`,
    project: (s) => `project: ${s.file}`,
    trash: (s) => `trash: ${s.reason}`,
    staying: (n) => `Stay in the inbox: ${n}`,
  },
};
const speak = (settings) => TEXT[/^pt/i.test(settings.language ?? 'pt') ? 'pt' : 'en'];
const short = (text, size) => {
  const line = String(text).replace(/\s+/g, ' ').trim();
  return line.length > size ? `${line.slice(0, size - 3)}...` : line;
};

const answer = (permissionDecision, permissionDecisionReason) => ({ hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason });
const refuse = (reason = REFUSAL) => answer('deny', reason);

export function planWindow({ steps, staying }, settings) {
  const say = speak(settings);
  const name = (who) => (who === 'ai' ? say.ai : (settings.human ?? 'user'));
  const lines = [say.sort(steps.flatMap((s) => s.ideas).length)];
  let n = 0;
  for (const s of steps) {
    for (const i of s.ideas) {
      const [, month, day, time] = /^\d+-(\d\d)-(\d\d)T(\d\d:\d\d)/.exec(i.saved_at);
      lines.push(`${++n}. ${short(i.text, 90)}`, `   ${say.by(name(i.added_by), name(i.words_of))}, ${day}/${month} ${time}. ${i.why}`, `   -> ${say[s.to](s)}`);
    }
  }
  return [...lines, say.staying(staying.length)].join('\n');
}

const isSkill = (name) => String(name ?? '').split(':').at(-1) === ID;

function openWindow(event, settings) {
  const say = speak(settings);
  const request = short(event.tool_input?.args ?? '', 150);
  return answer('ask', request ? `${say.open}\n${say.request}: ${request}` : say.open);
}

/** After the skill opens for the first time in a conversation, tell the AI about waiting ideas and a full trash. */
function opened(event, settings) {
  if (isOpen(event.session_id)) return null;
  markOpen(event.session_id);
  if (!settings.library) return null;
  const n = listIdeas(settings.library).length;
  const news = [
    n ? `The inbox of the library has ${n} ${n === 1 ? 'idea' : 'ideas'} without a place. Tell the user in one line, and offer to sort the inbox.` : undefined,
    trashWarning(settings.library),
  ].filter(Boolean);
  return news.length ? { hookEventName: event.hook_event_name, additionalContext: news.join('\n') } : null;
}

const option = (command, name) => {
  const m = new RegExp(`--${name}(?:=|\\s+)(?:"([^"]+)"|'([^']+)'|([^\\s;&|]+))`).exec(command);
  return m?.[1] ?? m?.[2] ?? m?.[3];
};

/** The real path of a path in a command, or null if the command hides it in a variable. */
function typedPath(text, cwd) {
  if (!text || /[$%`]|^~/.test(text)) return null;
  return path.resolve(cwd ?? '.', text.replace(/^\/([a-zA-Z])(?=\/)/, (all, drive) => (process.platform === 'win32' ? `${drive}:` : all)));
}

function sortWindow(command, event, settings) {
  const plan = typedPath(option(command, 'plan'), event.cwd);
  const given = option(command, 'library');
  const library = given ? typedPath(given, event.cwd) : settings.library;
  if (!plan || !library || command.match(new RegExp(SORT, 'g')).length > 1) {
    return refuse('Use one "inbox sort" in the command, and write the full path of the plan, without variables.');
  }
  let content;
  try {
    content = readPlan(library, plan);
  } catch (e) {
    if (e instanceof RaizError) return null; // The command shows this error. Without a window it changes nothing.
    throw e;
  }
  markShown(library, plan);
  return answer('ask', planWindow(content, settings));
}

/** True if the task for a subagent names the library or its program. */
function givesLibrary(prompt, library) {
  if (/raiz\.mjs/i.test(prompt)) return true;
  if (!library) return false;
  const home = simplePath(path.resolve(library)).replace(/\/+$/, '');
  const drive = home.replace(/^([a-z]):/, '/$1');
  const said = prompt.replace(/[\\/]+/g, '/').toLowerCase();
  return [home, drive].some((p) => said.split(p).slice(1).some((after) => !/^[\w-]/.test(after)));
}

function before(event, settings) {
  const { tool_name: tool, tool_input: input = {} } = event;
  if (tool === 'Skill') return isSkill(input.skill) && !isOpen(event.session_id) ? openWindow(event, settings) : null;
  if (AGENTS.includes(tool)) return givesLibrary(String(input.prompt ?? ''), settings.library) ? refuse(ONE_AGENT) : null;
  if (FILE_TOOLS.includes(tool) && settings.library) {
    const file = simplePath(path.resolve(event.cwd ?? '.', input.file_path ?? input.notebook_path ?? ''));
    return file.startsWith(`${simplePath(path.resolve(settings.library, INBOX))}/`) ? refuse() : null;
  }
  if (SHELLS.includes(tool)) {
    const command = String(input.command ?? '');
    if (settings.library && harmsInbox(command, event.cwd, settings.library)) return refuse();
    if (SORT.test(command)) return sortWindow(command, event, settings);
  }
  return null;
}

/** The answer of the lock for one event of Claude Code, or null if there is nothing to say. */
export function decide(event) {
  try {
    const settings = readSettings();
    if (event.hook_event_name === 'PreToolUse') return before(event, settings);
    if (event.hook_event_name === 'PostToolUse' && isSkill(event.tool_input?.skill)) return opened(event, settings);
    if (event.hook_event_name === 'UserPromptExpansion' && isSkill(event.command_name)) return opened(event, settings);
    return null;
  } catch (e) {
    // A defect here must not open the door, and must not stop other work.
    if (event.hook_event_name !== 'PreToolUse') return null;
    if (event.tool_name === 'Skill') return isSkill(event.tool_input?.skill) ? openWindow(event, {}) : null;
    const text = JSON.stringify(event.tool_input ?? {});
    return /\.inbox(?![\w-])|inbox\s+sort/i.test(text) ? refuse(`The lock of the library has a problem: ${e.message}`) : null;
  }
}
