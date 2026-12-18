# Aspen agent instructions

## codebase-memory project id

The project id for every graph tool call in this repository (`search_graph`, `trace_path`,
`get_architecture`, `get_file_outline`, `get_code_snippet`, `query_graph`, `index_status`) is:

    C-Users-mockcomic-Documents-GitHub-BetterGitHub

Use it verbatim. Do not derive an id from the folder name, the git remote, or the repo path as
typed in the shell — graph calls fail on a mismatched id, and the failure looks like a missing
index rather than a wrong argument.

## No comments

Comments are not allowed anywhere in this project. Names, structure, tests, and the
markdown docs carry the meaning — source files stay comment-free.

- TypeScript, JavaScript, MJS/CJS: no `//` line comments, no `/* ... */` blocks, no JSDoc.
- CSS: no `/* ... */` blocks.
- HTML and SVG: no `<!-- ... -->` comments.
- Shell scripts: no `#` comments. Batch files: no `REM` or `::` lines.
- When writing or editing code, do not add comments, banners, section markers, or TODO
  notes — not even "temporary" ones. Explain through names, structure, and tests instead.
- Only the user's explicit request may put a comment back.
