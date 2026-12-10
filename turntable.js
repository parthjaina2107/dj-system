"use strict";

// At 33 1/3 RPM one complete turn corresponds to 1.8 seconds of audio.
function createTurntable(deck) {
  const { platter, vinyl, emptyAction } = deck.ui;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const turn = Math.PI * 2;
  let gesture;

  function reset() {
    gesture = null;
    const loaded = Boolean(deck.track);
    platter.setAttribute("role", loaded ? "slider" : "button");
    platter.setAttribute("aria-label", loaded ? "Jog Deck " + deck.letter : "Select record for Deck " + deck.letter);
    platter.title = loaded ? "Turn to seek, or use the arrow keys" : "Choose music";
    platter.setAttribute("aria-disabled", "false");
    if (loaded) {
      platter.setAttribute("aria-valuemin", "0");
      platter.setAttribute("aria-valuemax", String(deck.duration));
    } else {
      for (const key of ["min", "max", "now", "text"]) platter.removeAttribute("aria-value" + key);
    }
  }

  function render(position) {
    const degrees = motion.matches && !gesture ? 0 : position * 200;
    vinyl.style.transform = "rotate(" + degrees + "deg)";
    if (!deck.track) return;
    const value = String(Math.min(deck.duration, Number(position.toFixed(1))));
    if (platter.getAttribute("aria-valuenow") !== value) {
      platter.setAttribute("aria-valuenow", value);
      platter.setAttribute("aria-valuetext", value + " seconds");
    }
  }

  function angle(event) {
    const rect = platter.getBoundingClientRect();
    return Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2);
  }

  platter.addEventListener("click", () => {
    if (!deck.track) emptyAction.click();
  });
  platter.addEventListener("pointerdown", event => {
    if (!deck.track || event.button !== 0 || gesture) return;
    platter.setPointerCapture(event.pointerId);
    gesture = { id: event.pointerId, angle: angle(event), position: Number(deck.ui.seek.value), moved: false };
  });
  platter.addEventListener("pointermove", event => {
    if (gesture?.id !== event.pointerId) return;
    const next = angle(event);
    const delta = next - gesture.angle;
    gesture.angle = next;
    if (!delta) return;
    // Unwrap across the -π/π boundary without jumping a full turn.
    const distance = Math.atan2(Math.sin(delta), Math.cos(delta)) / turn;
    gesture.position = Math.max(0, Math.min(deck.duration, gesture.position + distance * 1.8));
    gesture.moved = true;
    deck.previewPosition = gesture.position;
    deck.ui.seek.value = gesture.position;
    deck.renderPosition();
  });
  platter.addEventListener("pointerup", event => {
    if (gesture?.id !== event.pointerId) return;
    const { moved, position } = gesture;
    gesture = null;
    if (moved) deck.seek(position);
  });
  platter.addEventListener("lostpointercapture", event => {
    if (gesture?.id !== event.pointerId) return;
    gesture = null;
    deck.previewPosition = null;
    deck.renderPosition();
  });
  platter.addEventListener("keydown", event => {
    if (!deck.track) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        emptyAction.click();
      }
      return;
    }
    const position = Number(deck.ui.seek.value);
    const step = event.shiftKey ? 5 : 0.1;
    const targets = { ArrowRight: position + step, ArrowUp: position + step,
      ArrowLeft: position - step, ArrowDown: position - step, Home: 0, End: deck.duration };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    deck.seek(Math.max(0, Math.min(deck.duration, targets[event.key])));
  });
  motion.addEventListener("change", () => deck.renderPosition());
  return { reset, render };
}

function createLibrary(decks, picker) {
  const target = () => decks.find(deck => !deck.track) || decks[0];
  const form = document.querySelector("#library-search");
  form.addEventListener("submit", event => {
    event.preventDefault();
    const term = form.querySelector("input").value.trim();
    if (term) picker.browse(target(), term);
  });
  for (const button of document.querySelectorAll(".library [data-search]")) {
    button.addEventListener("click", () => picker.browse(target(), button.dataset.search));
  }
  document.querySelector("#library-files").addEventListener("click", () => picker.openFiles(target(), false));
  document.querySelector("#library-spotify").addEventListener("click", () => picker.openFiles(target(), true));
  const covers = { A: "portrait", B: "night", C: "sunset" };
  const rows = decks.map(deck => {
    const row = document.createElement("button");
    row.innerHTML = '<i class="cover"></i><span></span><i class="transport-icon"></i>';
    row.firstElementChild.classList.add(covers[deck.letter]);
    row.addEventListener("click", () => deck.ui.play.click());
    document.querySelector("#session-tracks").append(row);
    return row;
  });
  function refresh() {
    const loaded = decks.filter(deck => deck.track);
    const playing = loaded.filter(deck => deck.voice);
    document.querySelector("#library-empty").hidden = Boolean(loaded.length);
    decks.forEach((deck, index) => {
      const row = rows[index];
      row.hidden = !deck.track;
      if (!deck.track) return;
      row.dataset.playing = Boolean(deck.voice);
      row.querySelector("span").textContent = deck.letter + " · " + deck.track.title;
      row.title = (deck.voice ? "Pause " : "Play ") + deck.track.title + " on Deck " + deck.letter;
      row.setAttribute("aria-label", row.title);
    });
    const first = playing[0] || loaded[0];
    document.querySelector("#now-cover").className = "cover " + covers[first?.letter || "A"];
    const heading = document.querySelector("#master-heading");
    heading.textContent = playing.length > 1 ? playing.length + " decks playing" : first?.track.title || "Your mix";
    heading.title = heading.textContent;
  }
  return { refresh };
}
