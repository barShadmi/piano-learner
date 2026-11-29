# Words · phase 2 · round 1
Score: 6/10. Score site not named anywhere in src/.
## Blocking
1. Clean.tsx:276, Lines.tsx:328: filled "Done" goes back to the page list while the real next steps are outline buttons. Rename back link "Back to pages" (outline); next steps "Next: find the lines", "Next: read the music".
2. run.ts:14: "needs the standard Windows install; see Help" but there is no Help screen. Put the fix in the message: "This copy of Claude Code can't be used for scanning. Install Claude Code from its official page (the Windows installer, not npm), then press Check again."
## Polish
3. Read.tsx:15 PLAN_NOTE: say reading is slow ("Each line takes about a minute. A 6-page song takes about 20 minutes. You can leave this screen open.") and "Reading uses your Claude plan."
4. Read.tsx:197: remove the file path (show only on problems).
5. "Claude" vs "Claude Code" mixed (check.ts:46-51, scanRunner.ts:71-74); use "Claude Code" for the program.
6. Review: one name "note to check" everywhere (Read says "Unsure notes", buttons "Previous/Next problem").
7. Explain the "?" mark: "? = Claude was not sure about this note."
8. Review line tabs: "Line 1", "Line 2 · 1 to check".
9. Review edit panel: "One key up/down", "Octave up (8 white keys)", "quarter (1 beat)", "whole (4 beats)".
10. Review.tsx:423 "Did the change again." -> "Redid the change."
11. Review.tsx:837 note vs enabled button: disable button or "Connect your piano to use this."
12. Lines: "Find the lines" vs "Split into lines": one name; hint "A line is one row of music, both hands together."; NO_LINES -> "No music found on this page."
13. Lines.tsx:403 drop "8 pixels".
14. Clean: "Tilt: as found" -> "Tilt: automatic".
15. Library: "Play:" label or "Play melody" etc.
16. Library running: hide "Claude makes these from your song"; button "Stop making".
17. Library.tsx:24-26 "try again" vs "check again": same words everywhere.
