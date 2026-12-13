# PEEK-134 match stats

Best round means fastest win by round clock, earliest on ties. Draws count
toward the round number. Damage is actual HP removed. Accuracy is hits divided
by shots, shown to the nearest percent, with 0% for no shots. A dash means no wins.

Run node --test. Serve the repository root and open stats.html or phone.html in
this directory for the deterministic screenshots. The harness supplies fixed
intents and two close spawns. Real combat resolves a miss, a bot win, a mutual KO
and a final 5–1 score. No match stats, scores or damage are injected.

menus.html adapts the PEEK-123 full-page browser test. Its old Hard tap at x=708
selects Expert in the four-button layout, so this version taps Hard at x=582.
It also checks zero-shot accuracy, bot totals and resets. Browser touch events
are synthetic and the phone screenshot uses an 844 × 390 viewport.
