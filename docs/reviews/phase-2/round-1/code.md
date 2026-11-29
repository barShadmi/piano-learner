# Code · phase 2 · round 1
Score: 8/10. No Blocking. Typecheck ok, 1362 tests pass, ESLint 0 errors / 1 warning. No Web Audio; workers for heavy picture work; IPC inputs checked.
## Polish
1. Review.tsx (941 lines): split into hooks useReviewDraft / useListen / usePianoStatus and components (editor, line strip), each file < ~300 lines.
2. Review.tsx:347-389 header copied twice, bad indentation: one ReviewHeader.
3. Review.tsx:49-57 pitchFromName/NOTE_BASES belong in shared/review.ts.
4. Library.tsx:218 eslint warning; add `--max-warnings 0` to lint.
5. IPC channels typed by hand twice; one shared ipcChannels.ts; one naming style.
6. ScannerCheckReply duplicates ClaudeCheck (scans.ts:379 / check.ts:14).
7. scanRunner / simplifyRunner duplicate short(), LEFTOVER_AGE_MS, ATTEMPTS, clean-up, texts; move to claude/common.ts; rename ScanArgsInput.
8. fakeClaudeTools and fakeClaude.mjs live in production folder; move to claude/testing/.
