// Écran allumé pendant qu'on lit une recette (API Wake Lock du navigateur, si elle existe).
let lock = null;
let wanted = false;

async function acquire() {
  try {
    if (wanted && !lock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    }
  } catch { lock = null; }
}

document.addEventListener('visibilitychange', () => { if (wanted) acquire(); });

export function keepScreenOn(on) {
  wanted = !!on;
  if (wanted) acquire();
  else if (lock) { lock.release().catch(() => {}); lock = null; }
}
