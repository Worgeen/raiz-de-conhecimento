# Maintain the library

Start with `raiz start`. Show draft roots and pending conflicts to the user.

Each task that changes a leaf or a root ends with these three steps:
- [ ] `raiz maps`
- [ ] `raiz test --root <root>`: it says which questions are missing and which must be answered again, and prints the task for each tester. Add a question for each new leaf with `--add`. Start a new agent for each task, with that exact text. Save what it reached with `--answers`.
- [ ] `raiz check --root <root>`: no errors, and no warning that starts with "The blind test".

## Contents
1. Add a source
2. Correct a leaf
3. Replace outdated information
4. Decide a pending conflict
5. Move, rename, split
6. Review the library

## 1. Add a source
1. Read the map of the root, and search for the ideas of the source.
2. Collect web pages and videos with the skill `scraping-detalhado`, in a temporary folder.
3. `raiz shelve`, with the file as it came. New version of a source: a new name and `--replaces <old source>`. The old one stays.
4. Read each part. An idea that exists gets one more source in its leaf. A new idea gets a new leaf. Save the card of each part.
5. Compare with a second AI (section 2, step 3) and confirm the changed leaves.

## 2. Correct a leaf
1. Read the part in `sources`. The source decides, not your memory.
2. Change the leaf. A change of meaning needs a new `generated` time and `status: "draft"`.
3. Start a new agent that does not know this conversation: "Compare this leaf with the parts in its `sources`. Find a different meaning, a claim stronger than the source, or something that is not there. Do not change files."
4. Correct the problems. If the correction changed the meaning, compare again with a new agent.
5. `raiz verify <leaf> --by claude-code/<model>`.

If the user checked the leaf with the source in person, use `--by human:<name>`. Only then.

## 3. Replace outdated information
1. Is it really outdated, or is it a conflict? For a conflict, the user decides first.
2. Write the new leaf, compare it and confirm it, as in section 2.
3. `raiz retire <old leaf> --replacement <new leaf>`. The old leaf stays and points to the new one.
4. The command shows the leaves that link to the old one. Decide for each if the link must go to the new leaf.

## 4. Decide a pending conflict
Show both sides, the sources and your recommendation. After the decision, write the adopted rule in `# Rule`, keep the other one in `# Limits`, remove `x-raiz-conflict`, and confirm the leaf again.

## 5. Move, rename, split
- `raiz move <from> <to>` shows the changes. Show them to the user. After a yes, add `--yes`. It repairs the links. Do not move files by hand.
- More than 40 leaves, or a map above its limit: `raiz move <root> --open-branches`.
- A branch above the limit: propose a new root to the user.

## 6. Review the library
1. `raiz check`: correct the errors. For each warning, decide or ask.
2. `raiz card`: parts that were not read.
3. Leaves with `stale_after` in the past, and pending conflicts.
4. Ideas in the inbox.
5. Tell the user: what is good, what you corrected, what needs a decision.
