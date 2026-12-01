# Personal website

This is the repository for my [simple personal website](https://james.sjhl.nz).

It uses [Quarto](https://quarto.org/) and [GitHub Pages](https://pages.github.com/).

The code is licensed under GPL-3.0 (i.e., it is free software), but the content is licensed under CC-BY-SA-NC-4.0 (i.e., somewhat free to use yourself, just not for making money!).

## Adding post

```bash
uv run new.py post "My Post Title" -c category
```
This is creathed a new post in `posts/my-post-title/index.qmd` with the appropriate front matter as well as put you on a new git branch.

## Adding short form post

```bash
uv run new.py short "My Short Form Title" -c category
```

This creates a new short form post in `shorts/my-short-form-title.qmd` with the appropriate front matter, yet *It doest not* put you on a new git branch.

## LessWrong quick takes

Quick takes posted on [LessWrong](https://www.lesswrong.com/users/1jamesthompson1) are synced into generated short-form pages in `shorts/`. They appear in the [Short Forms](shorts.qmd) listing and the homepage's Recent Shorts exactly like the hand-written shorts, with a link to the original LessWrong post at the bottom of each page.

The sync uses LessWrong's per-user shortform RSS feed and runs automatically as a Quarto pre-render step (see `pre-render` in `_quarto.yml`). To refresh it manually:

```bash
uv run python scripts/sync_lesswrong.py
```

If the feed cannot be reached, the existing YAML file is left in place so the site can still build.

## Previewing the site locally

Yo ucan preview this using quarto

```bash
uv run quarto preview
```

## Setting up environment

### Install Quarto

Follow instructions at https://quarto.org/docs/get-started/

### Clone repository

This can be done with

```bash
git clone https://github.com/jamesthompson/1jamesthompson1.github.io.git
cd 1jamesthompson1.github.io
```

### Install dependencies

```bash
uv sync
```
