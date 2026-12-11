
const $ = s => document.querySelector(s);
const record = $(".record"), stack = document.createElement("div");
stack.className = "record-stack";
record.replaceWith(stack);
const records = [];
function arrangeRecords() {
  records.forEach((card,i) => {
    card.dataset.depth = i; card.hidden = i > 2;
    card.setAttribute("aria-label",card.querySelector(".song-name").textContent);
  });
  stack.hidden = !records.length;
  syncCoverButton();
}
stack.addEventListener("click",e=>{
  const card=e.target.closest(".record");
  if (!card) return;
  const index=records.indexOf(card);
  if(index>0){records.unshift(...records.splice(index,1));arrangeRecords();}
  else card.setAttribute("aria-pressed",String(card.getAttribute("aria-pressed")!=="true"));
});
let drag = null;
let skipClick = false;

stack.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  skipClick = false;

  const card = playButton.contains(event.target)
  ? records[0]
  : event.target.closest(".record");
  if (!card || card !== records[0]) return;

  drag = {
    card,
    id: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    moving: false
  };
});

stack.addEventListener("pointermove", (event) => {
  if (!drag || event.pointerId !== drag.id) return;

  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;

  if (!drag.moving) {
    if (Math.abs(dx) < 7 || Math.abs(dx) <= Math.abs(dy)) return;
    drag.moving = true;
    drag.card.setPointerCapture(event.pointerId);
    drag.card.classList.add("is-dragging");
  }

  drag.card.style.translate = `${dx * 0.85}px 0`;
});

function finishDrag(event) {
  if (!drag || event.pointerId !== drag.id) return;

  const { card, startX, moving } = drag;
  drag = null;
  if (!moving) return;

  skipClick = true;
  const dx = event.clientX - startX;
  const threshold = card.offsetWidth * 0.22;

  if (event.type === "pointerup" && Math.abs(dx) >= threshold) {
    if (dx < 0) {
      records.push(records.shift());
    } else {
      records.unshift(records.pop());
    }
    records.forEach(item => item.setAttribute("aria-pressed", "false"));
    arrangeRecords();
  }

  card.classList.remove("is-dragging");
  card.style.removeProperty("translate");
}

stack.addEventListener("pointerup", finishDrag);
stack.addEventListener("pointercancel", finishDrag);
stack.addEventListener("lostpointercapture", finishDrag);

// 拨完松手时，避免浏览器把同一个动作再算作一次点击。
stack.parentElement.addEventListener("click", (event) => {
  if (skipClick && event.detail > 0 && stack.contains(event.target)) {
    event.stopPropagation();
    skipClick = false;
  }
}, true);
const player = document.querySelector("#player");
const playButton = document.querySelector("#play-selected");
const playerStatus = document.querySelector("#player-status");

const strip = document.querySelector("#playback-strip");
const toggleAudio = document.querySelector("#toggle-audio");
const seek = document.querySelector("#seek");
const elapsed = document.querySelector("#elapsed");
const durationLabel = document.querySelector("#duration");

function clock(seconds) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function syncStrip() {
  const duration = Number.isFinite(player.duration) ? player.duration : 0;
  const current = duration ? Math.min(player.currentTime, duration) : 0;

  seek.max = duration;
  seek.value = current;
  seek.disabled = duration === 0;
  seek.style.setProperty("--played", `${duration ? current / duration * 100 : 0}%`);

  elapsed.textContent = clock(current);
  durationLabel.textContent = clock(duration);
  seek.setAttribute("aria-valuetext", `${clock(current)} / ${clock(duration)}`);

  toggleAudio.textContent = player.paused ? "▶" : "Ⅱ";
  toggleAudio.setAttribute("aria-label", player.paused ? "继续播放" : "暂停");
}

for (const eventName of ["loadedmetadata", "durationchange", "timeupdate",
                         "play", "pause", "ended", "emptied"]) {
  player.addEventListener(eventName, syncStrip);
}

player.addEventListener("loadedmetadata", () => {
  strip.hidden = false;
});

seek.addEventListener("input", () => {
  if (!seek.disabled) {
    player.currentTime = Number(seek.value);
    syncStrip();
  }
});

toggleAudio.addEventListener("click", async () => {
  if (player.paused) {
    try {
      await player.play();
    } catch {
      playerStatus.textContent = "暂时无法继续播放，请再点一次。";
    }
  } else {
    player.pause();
  }
});

player.controls = false;

stack.append(playButton);
function syncCoverButton(){
 const current=records[0];
 const playing=current && current.dataset.id===player.dataset.id && !player.paused;
 playButton.textContent=playing?"Ⅱ":"▶";
 playButton.setAttribute("aria-label",playing?"暂停":"播放");
}
for(const event of ["playing","pause","ended","error"]){
 player.addEventListener(event,()=>{
  syncCoverButton();
  const prefix={playing:"正在播放",pause:"已暂停",ended:"播放完毕",error:"无法播放，请刷新唱片后重试"};
  if(player.dataset.song) playerStatus.textContent=prefix[event]+" · "+player.dataset.song;
 });
}
playButton.onclick=async()=>{
 const card=records[0];
 if(!card)return;
 if(player.dataset.id===card.dataset.id && !player.paused){player.pause();return;}
 if(player.dataset.id!==card.dataset.id || player.error){
   player.src=card.dataset.url; player.dataset.id=card.dataset.id;
   player.dataset.song=card.querySelector(".song-name").textContent;
 }
 try{await player.play();}catch{playerStatus.textContent="播放失败，请刷新唱片后重试。";}
};
