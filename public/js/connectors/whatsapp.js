// Pure: turns a WhatsApp chat export into one "## date" section per day. No DOM.
import { CHAT_PREFIX, DATED_MARK, chatDate, cleanLine, detectOrder } from '../dates.js';

/** Placeholders WhatsApp writes where a message has no text. */
const PLACEHOLDER =
  /^(<[^>]*omitted>|<attached: [^>]*>|(image|video|audio|sticker|GIF|document|Contact card) omitted|(This message was|You) deleted( this message)?\.?|null)$/i;
const ENCRYPTED = /messages and calls are end-to-end encrypted/i;
/** iPhone exports give system messages a sender and start the body with a left-to-right mark. */
const SYSTEM =
  /(created (this )?group|created group|\badded\b|\bremoved\b|\bleft$|joined using|changed (the|this|their)|security code|missed (voice|video) call|pinned a message|now an admin)/i;

/** An Android system line whose quoted group name holds a colon, so it looks like "sender: text". */
const QUOTED_SYSTEM = /\b(created (this )?group|changed the (subject|group)|changed this group)\b.*["“]/i;

const lines = (text) => text.split(/\r?\n/);
const prefixOf = (line) => CHAT_PREFIX.exec(cleanLine(line));

/** Stamped "sender: text" lines, if they are most of the stamped lines (group notices aside), else 0. */
function countMessages(all) {
  const bodies = all.filter(prefixOf).map((l) => cleanLine(l).slice(prefixOf(l)[0].length));
  const hasSender = (b) => /^[^:]{1,60}:\s/.test(b);
  const sent = bodies.filter(hasSender).length;
  // WhatsApp's own encryption notice settles it, however short the chat.
  if (sent && bodies.some((b) => ENCRYPTED.test(b))) return Math.max(sent, 2);
  // A diary that stamps each line with a time is not taken for a chat.
  const notices = bodies.filter((b) => !hasSender(b) && SYSTEM.test(b)).length;
  return sent >= (bodies.length - notices) / 2 ? sent : 0;
}

/** @param {string} text @returns {boolean} whether it looks like an exported chat (from its first line). */
export function isChat(text) {
  const all = lines(text);
  const first = all.find((l) => cleanLine(l).trim());
  return Boolean(first && prefixOf(first)) && countMessages(all) >= 2;
}

/** Whether the text holds chat messages at all, such as a pasted part of a chat: enough to start it private. */
export const hasMessages = (text) => countMessages(lines(text)) > 0;

/** The message of one prefixed line, or null for a system message or a placeholder. */
function message(line) {
  const after = cleanLine(line).slice(prefixOf(line)[0].length);
  const m = /^([^:]{1,60}):\s(.*)$/.exec(after);
  if (!m || QUOTED_SYSTEM.test(m[1])) return null; // Android system lines have no sender
  const [, sender, body] = m;
  const marked = /:\s\u200e/.test(line);
  if (PLACEHOLDER.test(body.trim()) || ENCRYPTED.test(body) || (marked && SYSTEM.test(body))) return null;
  return [`${sender}: ${body}`];
}

/**
 * @param {string} text the exported chat
 * @param {'dmy'|'mdy'} [order] the user's answer, when the file does not settle it
 * @returns {{text:string, days:number, messages:number}|null} null when it is not a chat, or day/month order is unknown
 */
export function chatToMarkdown(text, order) {
  if (!isChat(text)) return null;
  const all = lines(text);
  const found = detectOrder(all) ?? order ?? null;
  /** @type {Map<string, string[][]>} */
  const days = new Map();
  let current = null;
  for (const line of all) {
    const stamp = prefixOf(line);
    if (stamp) {
      const when = chatDate(stamp, found);
      if (when.ambiguous) return null;
      current = message(line);
      if (!current || !when.date) continue;
      if (!days.has(when.date)) days.set(when.date, []);
      days.get(when.date).push(current);
    } else if (current && cleanLine(line).trim()) current.push(cleanLine(line));
  }
  if (!days.size) return null;
  const out = [DATED_MARK];
  let messages = 0;
  for (const [date, list] of days) {
    messages += list.length;
    out.push(`## ${date}`, ...list.flat().map((l) => (l.startsWith('## ') ? ` ${l}` : l)), '');
  }
  return { text: out.join('\n'), days: days.size, messages };
}
