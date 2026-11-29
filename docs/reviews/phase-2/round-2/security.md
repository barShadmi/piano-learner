# Security and privacy · phase 2 · round 2
Score: 9/10. Nothing Blocking. Round 1 items 1-3 fixed; item 4 (shared Claude lock) deferred.
## Polish
1. One shared "Claude Code is busy" lock across scan and simplify (two Claude processes can run on Bar's plan at once); test.
2. scans:remove vs scanner:start race: set active scan id before first await and re-check inside remove's inOrder callback; test.
