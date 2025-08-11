const spinButton = document.getElementById('spin');
const prizeDisplay = document.getElementById('prize');
const reels = [document.getElementById('reel1'), document.getElementById('reel2'), document.getElementById('reel3')];
const spinSound = new Audio('/sounds/spin.wav');
const winSound = new Audio('/sounds/win.wav');

const prizeSymbols = {
  'VIP Tickets': '<img src="/img/VIP Tickets.png" alt="VIP Tickets" width="50">',
  'Monster Shrink': '<img src="/img/Monster Shrink.png" alt="Monster Shrink" width="50">',
  'GoPro': '<img src="/img/GoPro.png" alt="GoPro" width="50">',
  'Speakers': '<img src="/img/Speakers.png" alt="Speakers" width="50">',
  'Good Luck': '<img src="/img/Good Luck.png" alt="Good Luck" width="50">'
};

function spinReel(reel, delay, finalSymbol) {
  let spins = 0;
  const interval = setInterval(() => {
    reel.innerHTML = randomSymbol();
    spins++;
    if (spins > delay) {
      clearInterval(interval);
      reel.innerHTML = finalSymbol;
    }
  }, 100);
}

function randomSymbol() {
  const symbols = Object.values(prizeSymbols);
  return symbols[Math.floor(Math.random() * symbols.length)];
}

spinButton.addEventListener('click', () => {
  spinButton.disabled = true;
  prizeDisplay.textContent = "";
  fetch('/spin').then(res => res.json()).then(data => {
    if (!data.prize) {
      prizeDisplay.textContent = "No prizes available or already played.";
      return;
    }
    spinSound.play();
    const symbol = prizeSymbols[data.prize] || randomSymbol();
    reels.forEach((r, i) => spinReel(r, 10 + i * 5, symbol));
    setTimeout(() => {
      spinSound.pause(); spinSound.currentTime = 0;
      winSound.play();
      prizeDisplay.innerHTML = `You Won: ${data.prize}! 🎉
We will contact you soon to take your prize!`;
    }, 1500);
  }).catch(() => {
    prizeDisplay.textContent = "Error spinning.";
  });
});
