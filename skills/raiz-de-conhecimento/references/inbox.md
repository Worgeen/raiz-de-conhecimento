# Sort the inbox

1. `raiz start` shows the roots. `raiz inbox` lists the ideas. `raiz inbox <idea>...` shows complete texts.
2. Choose a place for each idea, with this question: **"Is this useful in another project?"**

| Answer | Place |
|---|---|
| Yes, and a root has the subject | `root` |
| Yes, but no root has the subject | It stays. Two or three ideas about one new subject: propose a new root |
| No, only in one project | `project`: a file of that project. First write the exact text there |
| It repeats another idea, or the user does not want it | `trash`, with the reason |

3. Show the list to the user in the chat: idea, who added it, place. Correct it with the answer.
4. Write the plan to a temporary file. Ideas that stay are not in the plan.
```json
[{"ideas":["2026-12-16_14-32-08","2026-12-16_15-10-40"],"root":"apps","source":"ideas-2026-12-16"},
 {"ideas":["2026-12-16_14-40-11"],"project":"D:/Dev/app/notes.md"},
 {"ideas":["2026-12-16_15-02-47"],"trash":"Repeats 2026-12-16_14-32-08"}]
```
5. Run `raiz inbox sort --plan "<full path>"`, alone in its command, with no variable in the path. A window asks the user. The script removes an idea only after its exact text is in the new place.
6. The ideas are now an original in the root, and not leaves yet. Continue with section 1, step 4 of the maintenance guide: read the parts, write the leaves, compare, confirm.

In a leaf from an idea with `Words of: ai`, write in `# Limits`: "Suggested by an AI in a conversation. No source confirms it."
In a leaf from an idea of the user, write: "Experience or decision of the user", with the date.

The trash: only the user empties it, in Windows Explorer.
