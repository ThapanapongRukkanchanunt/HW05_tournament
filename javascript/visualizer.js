export function resultLabel(result) {
  if (result === 0 || result === "P0") return "Player 0 win";
  if (result === 1 || result === "P1") return "Player 1 win";
  return "Draw";
}

export function renderMatchLog(container, games) {
  container.innerHTML = "";
  for (const game of games) {
    const row = document.createElement("div");
    row.className = "game-row";
    row.textContent =
      `${game.player0} vs ${game.player1} | ${resultLabel(game.result)}`;
    container.appendChild(row);
  }
}
