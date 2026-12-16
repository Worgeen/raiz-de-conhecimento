#!/usr/bin/env node
// Claude Code calls this file before some actions (see hooks/hooks.json).
// It gets the event as JSON and prints the answer: ask the user, refuse, or nothing.
import fs from 'node:fs';
import { decide } from './lib/lock.mjs';

let event;
try {
  event = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  event = {};
}
const answer = decide(event);
if (answer) console.log(JSON.stringify({ hookSpecificOutput: answer }));
