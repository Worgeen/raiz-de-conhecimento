# Raiz de Conhecimento

A Claude Code plugin that works as the librarian of your second brain. You talk to Claude in your language. It saves ideas, studies sources, and finds what you already know, in a folder of small Markdown files on your computer.

## What it does

| You say | It does |
|---|---|
| "guarda isso" / "save this idea" | Saves your exact words in an inbox, with date, time and who wrote them |
| "organiza a caixa de entrada" / "sort the inbox" | Shows where each idea can go, and moves it only after you say yes |
| "cria uma raiz sobre..." / "study this and keep it" | Stores the complete source, writes one small file for each idea, and compares it with the source |
| "o que eu já sei sobre..." / "what do I know about..." | Opens only the files that answer, and tells you the limits of the evidence |
| "atualiza a raiz" / "update the root" | Adds a new source. If it conflicts with the old one, you decide |

## How it is organized

A **root** is one subject. A **leaf** is one idea in one file, with the rule, the reason, the limits and an exact quote of the source. The complete source stays next to them and is never changed. Maps (`index.md`) lead an AI to the right leaf, so it reads little.

Before a root is finished, Claude compares each leaf with the source, and a script looks for errors: a quote that is not in the source, a broken link, a part that was not read, a file that is too large.

One agent does all the work. The skill never starts subagents, so it uses fewer tokens.

## Locks

They are code, not instructions that an AI can forget:

- A window asks you before Claude opens the skill by itself.
- A window shows the complete plan before ideas leave the inbox.
- Claude cannot give work in the library to a subagent.
- Claude cannot delete the inbox, its trash, or the library folder with the usual commands.

A lock is a protection against mistakes, not a security system: a command written in an unusual way can pass. Keep a backup or use Git.

## Install

You need [Claude Code](https://claude.com/claude-code) and [Node.js](https://nodejs.org) (tested with version 26). No other packages are necessary.

In Claude Code, type these two lines, one at a time:

```
/plugin marketplace add Worgeen/worgeen-skills
/plugin install raiz-de-conhecimento@worgeen-skills
```

Restart Claude Code. Then say "cria uma raiz sobre..." or "guarda isso". The first time, it asks four things: the folder of the library, your language, a name for what you confirm, and if you want Git history.

To collect web pages, it uses the plugin `scraping-detalhado`, and for videos `video-learn`, from the same marketplace. Both are optional: you can also give it files.

## Privacy

Your library stays in the folder that you choose. The plugin sends it nowhere. Claude reads the files that it needs to answer you, as with any other file that you ask it to read.

## Tests

```
cd skills/raiz-de-conhecimento/scripts
node --test test/
```

## License

MIT
