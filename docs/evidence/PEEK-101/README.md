Run node --test from the checkout. Open preview.html for the screenshot fixture.
It starts via Enter and advances 70 fixed frames with a dummy opponent,
display-only walls, a firing intent and a stub HUD. Shot angles vary.

Integration assumptions pending PEEK-102/104: input.intent is an Intent or
a function of the player. Main clears writable pausePressed/mutePressed.
HUD titleChoice(x,y) returns easy, normal or hard at logical coordinates.
Enter starts normal by default. Tap or Enter after matchEnd returns to title.
Higher HP wins on timeout. Equal HP or simultaneous deaths replay without a point.
