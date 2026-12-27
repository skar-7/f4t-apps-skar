# CodeGames

CodeGames is a team word game for Free4Talk rooms. Two clue givers see the hidden board key. Their teammates use voice chat to find their team’s words before the other team does.

## Run locally

From this directory, start a static server. No packages are required.

```powershell
python -m http.server 3457 --bind 127.0.0.1
```

Open [the local room simulator](http://127.0.0.1:3457/dev/). In any two of its player panels, pick one clue giver and one guesser. They can sit on the same team or different teams. Start the match in Remy’s host panel. A team borrows from the other team when it has no online clue giver or no online guessers. The other panels can watch, join, or test leaving and rejoining. Voice and video come from Free4Talk in an actual room.

During a match, use **Change team or role** to pick a seat or watch. With two active players, **Swap roles** trades clue giver and guesser while keeping their teams. If a clue giver leaves that role, the game reshuffles the hidden card types and clears the current clue. The revealed cards and score stay in place.

Run `node --test test/game.test.mjs` to verify the game rules and hidden board state.

## Test in Free4Talk

Host this folder on HTTPS with `index.html`, `icon.png`, and `assets/` together. Follow the [developer mode guide](../app-store/ReadMe.md) to register the hosted URL in a Free4Talk room. Start a match with two people, swap roles, and try adding someone mid-match. Verify that only clue givers see unrevealed card types, the match pauses when there’s no clue giver or no guesser, and the minimized board ignores game input. Follow the [publishing guide](../app-store/Publish.md) when the room test passes.

- **Store name** CodeGames
- **Store description** Give one-word clues in voice chat and race the other team to find five words. Avoid the black card or lose instantly.

## Game files

- `assets/game.mjs` handles the board, turns, scoring, and public snapshots.
- `assets/session.mjs` manages owner and guest sessions, including reconnects and private key delivery.
- `assets/free4talk.mjs` handles messages and profile rendering for Free4Talk and the local simulator.
- [PLAN.md](./PLAN.md) records the rules and the release checks.
