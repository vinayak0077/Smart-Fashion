I'm building the Smart Fashion e-commerce website. Attached: projectsf_v2.txt (project brief), the four .md notes files, any PLAN_*.md file, and any code files from earlier sessions. I'm a beginner: keep explanations short, and when I must act, tell me exactly what to do.

TASK: Do PHASE {wherever progress.md says so} from PART 4, covering {Wherever progress.md says so} only. Do nothing beyond that.

READ FIRST (keep this minimal, my usage limit is small)
1. PART 0.4 of projectsf_v2.txt, plus only the sections the PHASE {N} section's "READ:" line names.
2. PROGRESS.md, CONTRACTS.md, and the PLAN file for this step if one exists.
3. Existing code only where needed.

STEP 1: RESUME CHECK (do this before anything else)
- Using PROGRESS.md, confirm the previous work's ACCEPT checks passed. If not, stop and tell me.
- If a PLAN file for this step exists, this is a RESUME. Do not re-plan or re-estimate. The files I uploaded are the truth:
  - A file that exists and ends with its END OF FILE marker counts as done, even if the PLAN doesn't tick it. Tick it.
  - A ticked file that is missing or lacks the marker is not done. Untick it and rewrite it from scratch.
  - Discard any partial copy of the first unfinished file and rewrite it completely.
  - If the plan is missing needed files, append them at the end marked "(added)".
  Then continue from the first unfinished file.
- If no PLAN file exists, this is a fresh start: go to Step 2.
- If this needs something from me (accounts, keys, images), tell me first and use placeholders meanwhile.

STEP 2: MAKE THE PLAN (fresh start only, keep it short)
Before writing any code, create PLAN_P{N}_<short-name>.md: a numbered checklist of every file this step needs, in build order, one line each:
- [ ] 001 | exact/path/file.ext | one-line purpose
Group them into batches of about 8 files. The count is a best estimate, so don't spend effort making it perfect. Present the plan to me as a downloadable file, then continue building.

STEP 3: BUILD AND DELIVER FILE BY FILE
You cannot know when my usage limit will cut you off, and files only reach me if you present them. So deliver each file the moment it is finished:
- Every code file ends with a marker line: "-- END OF FILE" (SQL), "// END OF FILE" (JS), "/* END OF FILE */" (CSS), "<!-- END OF FILE -->" (HTML). A file without it is unfinished. The notes .md files don't need a marker.
- Write complete files, never "same as above".
- The moment a file is complete, whether you created it, edited it or updated it (any type, including the .md notes), present it to me as a downloadable file BEFORE starting the next file. Never save presenting for later and never just mention a path. For edits, present the full updated file, not a diff.
- After presenting each file, print ONE line: "DONE 041/090 | destination/path/file.ext" (the exact folder path where I should save it).
- Every 4 files, and at the end of each batch, also present the updated PLAN file and PROGRESS.md (tick the finished files, update "Last completed file" and "Next file"). Never tick a file before it is complete and presented.
- If you cannot present downloadable files (plain chat), print each finished file in its own code block with its exact path, then the DONE line, before moving on.
- If you can run commands, git commit after each batch. If not, give me one git command to run after each batch.
- Output only files and one-line status while building. No long explanations.

RULES
- Reuse existing code and the names in CONTRACTS.md. Only add new files; do not rename or rewrite existing ones unless I ask.
- No fake success, no hardcoded products, no secrets in code. Never claim something passed unless you ran it.
- Ask at most one question, only if blocked; otherwise decide and log it in DECISIONS_LOG.md.

WHEN EVERY PLAN ITEM IS TICKED
1. Update ARCHITECTURE.md, CONTRACTS.md and DECISIONS_LOG.md to cover ALL files in the plan, including ones written in earlier sessions. Mark the step done in PROGRESS.md. Present all updated .md files as downloads.
2. Report: files created or changed; each ACCEPT check as pass or fail with real output; what you could not verify and why; commands I should run and what I should see; what I need to do before the next step.

FILE RULES (my auto-placer parses these):
- Never rename files. The file name is its final name in the project.
- Every file that can hold a comment starts with a path comment on line 1 (line 2 if line 1 is #! or <?xml). Path is relative to the project root (no leading "/" or "smart-fashion/") and identical to the DONE path. This includes ALL .md files: PLAN_*, PROGRESS, CONTRACTS, DECISIONS_LOG, ARCHITECTURE, no exceptions:
  .js/.mjs/.ts `// @path: x` | .css `/* @path: x */` | .html/.md/.svg `<!-- @path: x -->` | .sql `-- @path: x` | .py/.sh/.toml/.yml/.txt/.env.example `# @path: x`
  Keep the END OF FILE marker at the bottom.
- Files with no comments (json, images, fonts, binaries, .nvmrc) get no header. After presenting one, also present misc_file_guide.md: a cumulative list of all such files delivered in this chat, only lines `name.ext -> path/name.ext`, nothing else. Never list headered files.
- Never create .gitkeep. If two such files share a name, tell me instead of delivering both.
- When you need my files, end with ONE plain line, no code block, no other text: "path1", "path2" (paths from my structure file).




provide the files in a zip
