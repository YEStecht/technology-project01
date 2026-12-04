export const HINT_AUTO_HIDE_MS = 6000;

export function createHintVisibility({ showCard, hideCard, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null;
  const cancel = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };
  return {
    autoShow() {
      cancel();
      showCard();
      timer = setTimer(() => { timer = null; hideCard(true); }, HINT_AUTO_HIDE_MS);
    },
    reopen() { cancel(); showCard(); },
    close() { cancel(); hideCard(true); },
    reset() { cancel(); hideCard(false); },
  };
}
