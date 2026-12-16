# Format of roots and leaves

## Contents
1. Language and style
2. Labels
3. `root.md`
4. Leaf
5. Card of a part
6. Conflicts
7. Blind test questions

## 1. Language and style
- Leaves, `root.md` and the card of each part are in **English**, also when the source and the user use another language. Reason: the maps have one language, and English uses fewer tokens.
- Keep these in their original language: exact quotes, names, code, and terms that a client will see.
- `x-raiz-keywords` has the search words in the language of the user.
- Style: about 80% of ASD-STE100 (a standard for simple technical English). Short sentences, one instruction in each, active voice, the same word for the same thing.
- Meaning wins over style. "Can help" does not become "helps". "In one test" does not disappear.
- File and folder names: lowercase, no accents, hyphens, 60 characters maximum. The name tells the idea: `keep-maps-under-60-lines.md`.

## 2. Labels
Each label is on one line, and its value is JSON: text in double quotes, lists on the same line.

## 3. `root.md`
```markdown
---
type: "Root"
title: "Files for AI"
description: "How to write and organize files that an AI reads."
x-raiz-use-when: "You write instructions, notes or folders for an AI."
status: "draft"
x-raiz-branches: [{"id":"write-files","title":"Write files","description":"Size and content of one file."}]
---
```
- A branch is something that a person wants to do, not an author or a source. Theory without a clear use gets the name of its subject.
- Write `"draft"`. Only the command `verify <root>/root.md` makes a root `stable`.

## 4. Leaf
Path: `<root>/leaves/<idea>.md`. If the root has branch folders: `<root>/leaves/<branch>/<idea>.md`.

```markdown
---
type: "Leaf"
title: "Put the required steps at the end"
description: "A final checklist makes an AI follow the order."
x-raiz-use-when: "An AI must follow steps in order."
x-raiz-branch: "write-files"
x-raiz-keywords: ["passos obrigatórios", "lista final"]
sources: [{"id":"study","resource":"../originals/agent-files-study/parts/001.md","title":"Study of agent files","x-raiz-quote":"Put the required steps at the end of the file"}]
generated: {"by":"claude-code/<model>","at":"2026-12-15T18:00:00Z"}
status: "draft"
---

# Rule
Put the required steps in a checklist at the end of the file.[^study]

# Why
With a checklist at the end, 31 of 31 runs followed the order. Without it, 30 of 35.

# How to apply
1. Write the steps as `- [ ]` lines.
2. Make them the last section.

# Limits
The difference is small and comes from one study.

[^study]: Study of agent files
```

| Section | Content |
|---|---|
| `# Context` | Only if it changes the action. It goes before the rule |
| `# Rule` | Required. One idea: a rule, a method, or the statement of a theory |
| `# Why` | Required. One or two sentences. If the source gives no reason, write that it gives none |
| `# How to apply` | Short steps, if there are some |
| `# Limits` | Required. When it does not apply, and how strong the evidence is |

- `description` and `x-raiz-use-when` are the line of the map. An AI uses only them to decide if it opens the leaf. `x-raiz-use-when` describes the situation of the reader, in the words that a user would use.
- `x-raiz-quote` is copied from the part, character for character, with 15 characters or more. The path in `resource` starts at the folder of the leaf.
- Each important claim has a footnote. The footnote label is the `id` of a source.
- `generated.at` is the real time now, in UTC. After a change of meaning, write a new time and `status: "draft"`.
- The commands write `verified`, `superseded_by` and the status `stable` or `deprecated`.
- Limit: 100 lines, about 1,000 tokens. Above it, look for a second idea and make two leaves. Do not remove needed content to pass.

## 5. Card of a part
After you read a part, save its card:
```
raiz card --root <root> --source <source> --from <file.json>
[{"part":1,"about":"File size and the place of required steps","left_out":[{"idea":"History of the company","reason":"Not useful for the subject"}]}]
```
- `left_out` has each idea that did not become a leaf, with the reason. An empty list means: read, and nothing is left out.
- A part without a card is not read yet. A later conversation continues there.

## 6. Conflicts
1. If two statements seem to conflict, read both parts.
2. The conflict is not real (other situation, other date): write one line in `# Limits` with the reason, and continue.
3. The conflict is real: show both sides to the user, with your recommendation. The user decides.
4. After the decision: `# Rule` has the adopted rule. `# Limits` keeps the other rule with its source.
5. No decision yet: add `x-raiz-conflict: {"state":"pending","note":"<both sides in one line>"}`.

Newer does not mean correct. A new source with another number is a conflict until someone compares the two.

## 7. Blind test questions
For `raiz test --root <root> --add <file.json>`:
```json
[{"question":"Quantas linhas pode ter um arquivo para a IA?","leaf":"leaves/keep-files-under-100-lines.md"},
 {"question":"Qual banco de dados devo usar?","leaf":null}]
```
Use the words of a user, not the words of the title. `null`: the root has no answer, but the subject is near. The same question with another leaf replaces the old one.
