# Setup

`raiz setup` shows the settings and what is missing. Ask the user for each missing value, and wait. A folder or name that you find on the computer is an option to show, not an answer.

| Value | Ask |
|---|---|
| `library` | Which folder? It must be new or empty. Show the full path before you create it |
| `language` | Language for the chat and the search words, for example `pt-BR` |
| `human` | One word that shows that this person confirmed a leaf, for example `ana` |
| `git` | Git keeps the history of the files. `commit`: save after each finished work. `ask`: ask each time. `no`: no history |

1. `raiz setup --library "<folder>" --language <code> --human <name> --git <choice>`
2. After a yes to the folder: `raiz setup --create`
3. If `git` is `commit` or `ask`, and the folder is not a Git repository: ask, then run `git init` in it. A remote repository must be private, because the originals can have copyright and personal notes. Each push needs a yes.
4. Run `raiz start`. It must show the empty library.
5. Tell the user the three things that they can say now: "guarda isso", "cria uma raiz sobre...", "o que eu já sei sobre...". Use their language.

The skill needs Node.js. If `node` does not exist, tell the user, and ask before you install it.

**The locks.** A window must ask for a confirmation when an AI opens this skill. If it did not appear, and the user did not type the command, the locks are not active: the skill was copied without the plugin. Tell the user to install the plugin.
