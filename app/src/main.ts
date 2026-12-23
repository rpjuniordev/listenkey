// Listenkey app shell: the same UI is the Editor (desktop) and the Player (Android).
import { invoke } from "@tauri-apps/api/core";
import { openLkey, chordAt, inTauri, type Song, type TrackInfo } from "./lkey";
import { Player } from "./player";
import { Mixer } from "./mixer";
import { ProgressWindow } from "./progress";
import { setupApoio } from "./apoio";
import { Splash, imageReady } from "./splash";
import { buildMidi, exportableTracks } from "./midi";
import { INSTRUMENTS, applyTheme, colorFor, setColor, resetColors } from "./theme";
import { parseChord, voicing, degree } from "./theory";
import { resizeCanvas, type ViewContext } from "./views/common";
import { drawPianoRoll } from "./views/pianoRoll";
import { drawDrumGrid } from "./views/drumGrid";
import { drawFretboard } from "./views/fretboard";
import { drawSeekbar } from "./views/seekbar";
import { drawChordDiagram } from "./views/chordDiagram";

const ICON_PLAY = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 4.5v15L19.5 12z" fill="currentColor"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6.5 5h4v14h-4z M13.5 5h4v14h-4z" fill="currentColor"/></svg>';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const isMobile = /android|iphone|ipad/i.test(navigator.userAgent);
if (isMobile) document.body.classList.add("player-only");

const player = new Player($("audio"), $("video"));
const mixer = new Mixer($("audio"));
const progress = new ProgressWindow($("progress"));
$("btn-progress-close").onclick = () => progress.close();
let song: Song | null = null;
let track: TrackInfo | null = null;
let fretboardAsRoll = false; // guitar/bass: show the 88-key roll instead of the neck
let lastChord = -2;
let harmonicField: string[] = [];

const DEGREE_ORDER = ["I", "bII", "II", "bIII", "III", "IV", "#IV", "V", "bVI", "VI", "bVII", "VII"];
function buildHarmonicField() {
  const { tonic, mode } = song!.analysis.key;
  // only degrees that really matter in the song (by time played), max 8
  const dur = new Map<string, number>();
  let total = 0;
  for (const c of song!.analysis.chords) {
    const p = parseChord(c.chord);
    if (!p) continue;
    const d = degree(p, tonic, mode), t = c.end_time - c.start_time;
    dur.set(d, (dur.get(d) ?? 0) + t);
    total += t;
  }
  const set = [...dur.entries()].filter(([, t]) => t >= total * 0.03)
    .sort((a, b) => b[1] - a[1]).slice(0, 8).map(([d]) => d);
  const rank = (d: string) => {
    const minor = /[iv]/.test(d);
    return DEGREE_ORDER.indexOf(d.toUpperCase().replace("B", "b")) * 2 + (minor ? 1 : 0);
  };
  harmonicField = set.sort((a, b) => rank(a) - rank(b));
}

const STEM_LABELS: Record<string, string> = {
  piano: "Piano", guitarra: "Guitarra", baixo: "Baixo", bateria: "Bateria", voz: "Voz", outros: "Outros",
};
const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

// ---------------------------------------------------------------- loading
let mediaUrls: string[] = [];
function revokeMedia() {
  for (const u of mediaUrls) if (u.startsWith("blob:")) URL.revokeObjectURL(u);
  mediaUrls = [];
}
async function load(path: string) {
  const s = await openLkey(path);
  const { manifest, analysis } = s;
  // media is loaded into memory first, so Play answers at once
  const [audioUrl, videoUrl, stems] = await Promise.all([
    s.media(manifest.media.audio),
    manifest.media.video ? s.media(manifest.media.video) : Promise.resolve(null),
    Promise.all(Object.entries(manifest.stems ?? {}).map(async ([k, v]) => [k, await s.media(v)] as const)),
  ]);
  if (song) revokeMedia();
  song = s;
  mediaUrls = [audioUrl, ...(videoUrl ? [videoUrl] : []), ...stems.map(([, u]) => u)];
  player.load(audioUrl, videoUrl);
  mixer.load(Object.fromEntries(stems));
  $("no-video").style.display = manifest.media.video ? "none" : "flex";
  $("no-video").textContent = manifest.title;
  $("bpm").textContent = String(Math.round(analysis.bpm));
  $("key").textContent = `${analysis.key.tonic} ${analysis.key.mode === "major" ? "maior" : "menor"}`;
  const sel = $<HTMLSelectElement>("instrument");
  // every instrument is listed; the ones the analysis found nothing for stay greyed out
  const found = new Set(manifest.tracks.map((t) => t.id));
  const analysed: string[] | undefined = (analysis as { analysed_tracks?: string[] }).analysed_tracks;
  const why = (id: string) => analysed && !analysed.includes(id) ? "não analisado" : "não encontrado";
  const ids = [...Object.keys(INSTRUMENTS), ...[...found].filter((id) => !(id in INSTRUMENTS))];
  sel.innerHTML = ids
    .map((id) => found.has(id)
      ? `<option value="${id}">${INSTRUMENTS[id]?.label ?? id}</option>`
      : `<option value="${id}" disabled>${INSTRUMENTS[id]?.label ?? id} (${why(id)})</option>`)
    .join("");
  sel.value = manifest.default_track;
  selectTrack(manifest.default_track);
  buildChordStrip();
  buildHarmonicField();
  buildMixer();
  renderSections();
  lastChord = -2;
}

function selectTrack(id: string) {
  track = song?.manifest.tracks.find((t) => t.id === id) ?? null;
  applyTheme(id);
  fretboardAsRoll = false;
  const label = INSTRUMENTS[id]?.label ?? id;
  const exp = song?.analysis.tracks[id]?.experimental ? " (experimental)" : "";
  $("instrument-name").textContent = label.toUpperCase() + exp;
  const toggle = $("btn-view-toggle");
  toggle.classList.toggle("hidden", track?.view !== "fretboard");
  toggle.textContent = "Ver no piano roll";
  const ids = song?.manifest.tracks.map((t) => t.id) ?? [];
  $("knob").style.transform = `rotate(${(ids.indexOf(id) / Math.max(1, ids.length - 1)) * 270 - 135}deg)`;
}

function buildChordStrip() {
  if (!song) return;
  $("chord-strip").innerHTML = song.analysis.chords
    .map((c, i) => c.name === "N.C." ? "" :
      `<button class="chip" data-i="${i}" data-t="${c.start_time}"><small>${fmt(c.start_time)}</small>${c.name}</button>`)
    .join("");
}

function buildMixer() {
  const names = mixer.names;
  $("mixer").innerHTML = names.length
    ? names.map((n) => `<div class="row" data-stem="${n}">
        <span>${STEM_LABELS[n] ?? n}</span>
        <input type="range" min="0" max="1.5" step="0.05" value="1" />
        <button class="hw" data-act="mute" title="Silenciar">M</button>
        <button class="hw" data-act="solo" title="Solo">S</button></div>`).join("")
    : `<div class="empty">O mixer deixa silenciar ou solar cada instrumento para estudar tocando junto.
       Este arquivo foi criado sem as faixas separadas; analise a música de novo para usar o mixer.</div>`;
}

// ---------------------------------------------------------------- sections (saved loops)
interface Section { name: string; start: number; length: number }
const sectionsKey = () => `listenkey.sections.${song?.manifest.title}`;
const getSections = (): Section[] => JSON.parse(localStorage.getItem(sectionsKey()) ?? "[]");
function renderSections() {
  $("sections").innerHTML = getSections()
    .map((s, i) => `<li data-i="${i}">${s.name}<span>${fmt(s.start)} · ${s.length}s</span><button class="del" title="Excluir trecho">✕</button></li>`).join("");
}

// ---------------------------------------------------------------- per-frame update
let shownPaused = true;
function frame() {
  player.tick();
  mixer.sync();
  const t = player.time;
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  {
    const { ctx, w, h } = resizeCanvas($<HTMLCanvasElement>("seek"));
    drawSeekbar($("seek") as HTMLCanvasElement, ctx, w, h, t, player.duration, player.focus, song?.analysis.chords ?? [], accent);
  }
  if (song) {
    updateChord(t, accent);
    drawView(t, accent);
  }
  const paused = player.audio.paused;
  if (paused !== shownPaused) { // repainting every frame replaced the icon under the mouse and lost clicks
    shownPaused = paused;
    $("btn-play").innerHTML = paused ? ICON_PLAY : ICON_PAUSE;
  }
  requestAnimationFrame(frame);
}

function updateChord(t: number, accent: string) {
  const chords = song!.analysis.chords;
  const i = chordAt(chords, t);
  if (i === lastChord) return;
  lastChord = i;
  const cur = i >= 0 ? chords[i] : null;
  const parts = cur ? parseChord(cur.chord) : null;
  const { tonic, mode } = song!.analysis.key;
  $("chord-now").textContent = cur?.name ?? "—";
  $("chord-info").textContent = parts
    ? `RAIZ: ${parts.root} | QUALIDADE: ${parts.quality} | BAIXO: ${parts.bass} | GRAU: ${degree(parts, tonic, mode)}`
    : "RAIZ: — | QUALIDADE: — | BAIXO: — | GRAU: —";
  const next = chords.slice(i + 1).find((c) => c.name !== "N.C.");
  $("chord-next").textContent = next?.name ?? "—";
  const { ctx, w, h } = resizeCanvas($<HTMLCanvasElement>("chord-diagram"));
  drawChordDiagram(ctx, w, h, parts ? voicing(parts) : [], accent);
  // harmonic field: every degree used in the song, in scale order; the current one lit
  const now = parts ? degree(parts, tonic, mode) : "";
  $("degrees").innerHTML = harmonicField.map((d) => `<span class="${d === now ? "on" : "used"}">${d}</span>`).join("");
  document.querySelectorAll<HTMLElement>(".chip").forEach((el) => {
    const on = Number(el.dataset.i) === i;
    el.classList.toggle("on", on);
    if (on) el.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  });
}

function drawView(t: number, accent: string) {
  if (!track) return;
  const { ctx, w, h } = resizeCanvas($<HTMLCanvasElement>("view"));
  const v: ViewContext = { ctx, w, h, time: t, focus: player.focus, accent };
  const data = song!.analysis.tracks[track.id];
  if (track.view === "drum_grid") drawDrumGrid(v, data.hits ?? []);
  else if (track.view === "fretboard" && !fretboardAsRoll)
    drawFretboard(v, data.notes ?? [], track.id === "baixo" ? "baixo" : "guitarra");
  else drawPianoRoll(v, data.notes ?? []);
}

// ---------------------------------------------------------------- controls
async function pickFile(filters: { name: string; extensions: string[] }[], saveAs = false, defaultPath?: string) {
  if (!inTauri) return null;
  const d = await import("@tauri-apps/plugin-dialog");
  const r = saveAs ? await d.save({ filters, defaultPath }) : await d.open({ filters });
  return typeof r === "string" ? r : null;
}

const MEDIA_EXT = ["mp3", "wav", "flac", "m4a", "aac", "ogg", "opus", "mp4", "mkv", "mov", "webm", "avi"];
$("btn-open").onclick = async () => {
  const path = await pickFile([
    { name: "Listenkey, áudio ou vídeo", extensions: ["lkey", ...MEDIA_EXT] },
    { name: "Listenkey (.lkey)", extensions: ["lkey"] },
    { name: "Áudio ou vídeo", extensions: MEDIA_EXT },
  ]);
  if (!path) return;
  if (path.toLowerCase().endsWith(".lkey")) load(path).catch((e) => msg(String(e)));
  else analyzeSource(path); // a new song: analyse it first
};
$("btn-play").onclick = (e) => { player.toggle(); (e.currentTarget as HTMLElement).blur(); };
$("btn-start").onclick = () => player.seek(0);
// a clicked transport button must not keep the focus: Space would press it again
document.querySelector(".transport")!.addEventListener("click", (e) =>
  (e.target as HTMLElement).closest("button")?.blur());
$("btn-back").onclick = () => player.seek(player.time - player.focus);
$("btn-fwd").onclick = () => player.seek(player.time + player.focus);
const toggleFullscreen = () => document.body.classList.toggle("fullscreen-monitor");
$("btn-fullscreen").onclick = toggleFullscreen;
$("btn-fullscreen2").onclick = toggleFullscreen;
$("btn-loop").onclick = (e) => {
  player.setLoop(!player.loop);
  (e.currentTarget as HTMLElement).classList.toggle("on", player.loop);
};

// seek bar: click or drag
const seekCanvas = $("seek");
const seekTo = (e: PointerEvent) => {
  const r = seekCanvas.getBoundingClientRect();
  player.seek(((e.clientX - r.left) / r.width) * player.duration);
};
seekCanvas.onpointerdown = (e) => { seekCanvas.setPointerCapture(e.pointerId); seekTo(e); };
seekCanvas.onpointermove = (e) => { if (seekCanvas.hasPointerCapture(e.pointerId)) seekTo(e); };

document.querySelectorAll<HTMLElement>("[data-focus]").forEach((b) => (b.onclick = () => {
  player.focus = Number(b.dataset.focus);
  document.querySelectorAll("[data-focus]").forEach((x) => x.classList.toggle("on", x === b));
}));
document.querySelectorAll<HTMLElement>("[data-speed]").forEach((b) => (b.onclick = () => {
  player.setSpeed(Number(b.dataset.speed));
  document.querySelectorAll("[data-speed]").forEach((x) => x.classList.toggle("on", x === b));
}));
$("chord-strip").onclick = (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>(".chip")?.dataset.t;
  if (t) player.seek(Number(t));
};
$<HTMLSelectElement>("instrument").onchange = (e) => selectTrack((e.target as HTMLSelectElement).value);
$("knob").onclick = () => {
  const sel = $<HTMLSelectElement>("instrument");
  if (!sel.options.length) return;
  do sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
  while (sel.options[sel.selectedIndex].disabled);
  selectTrack(sel.value);
};
$("btn-view-toggle").onclick = (e) => {
  fretboardAsRoll = !fretboardAsRoll;
  (e.currentTarget as HTMLElement).textContent = fretboardAsRoll ? "Ver no braço" : "Ver no piano roll";
};

// mixer
$("mixer").oninput = (e) => {
  const row = (e.target as HTMLElement).closest<HTMLElement>(".row");
  if (row) mixer.set(row.dataset.stem!, { volume: Number((e.target as HTMLInputElement).value) });
};
$("mixer").onclick = (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
  const row = b?.closest<HTMLElement>(".row");
  if (!b || !row) return;
  const st = mixer.state.get(row.dataset.stem!)!;
  const key = b.dataset.act === "mute" ? "muted" : "solo";
  mixer.set(row.dataset.stem!, { [key]: !st[key] });
  b.classList.toggle("on", mixer.state.get(row.dataset.stem!)![key]);
};
$("btn-mixer-reset").onclick = () => { mixer.reset(); buildMixer(); };

// sections
$("btn-add-section").onclick = () => {
  if (!song) return;
  const list = getSections();
  list.push({ name: `Trecho ${list.length + 1}`, start: Math.floor(player.time * 10) / 10, length: player.focus });
  localStorage.setItem(sectionsKey(), JSON.stringify(list));
  renderSections();
};
$("sections").onclick = (e) => {
  const li = (e.target as HTMLElement).closest<HTMLElement>("li");
  if (!li) return;
  if ((e.target as HTMLElement).classList.contains("del")) {
    const list = getSections();
    list.splice(Number(li.dataset.i), 1);
    list.forEach((x, i) => { if (/^Trecho \d+$/.test(x.name)) x.name = `Trecho ${i + 1}`; });
    localStorage.setItem(sectionsKey(), JSON.stringify(list));
    return renderSections();
  }
  const s = getSections()[Number(li.dataset.i)];
  player.focus = s.length;
  player.seek(s.start);
  player.setLoop(true);
  $("btn-loop").classList.add("on");
};

// MIDI export: the whole song or a single instrument
const exportMenu = $("export-menu");
$("btn-export").onclick = (e) => {
  e.stopPropagation();
  if (!song) return msg("Abra uma música para exportar o MIDI");
  const ids = exportableTracks(song.analysis);
  const count = (id: string) => {
    const t = song!.analysis.tracks[id];
    return t.kind === "drums" ? `${t.hits!.length} batidas` : `${t.notes!.length} notas`;
  };
  const item = (key: string, label: string, extra: string, color?: string) =>
    `<button data-export="${key}" role="menuitem">${color ? `<i style="background:${color}"></i>` : ""}` +
    `<span>${label}</span><small>${extra}</small></button>`;
  exportMenu.innerHTML = `<div class="em-title">Exportar MIDI</div>` +
    item("*", "Completo (todos os instrumentos)", `${ids.length} faixas`) + "<hr>" +
    ids.map((id) => item(id, `Só ${INSTRUMENTS[id]?.label ?? id}`, count(id), colorFor(id))).join("");
  exportMenu.classList.toggle("hidden");
};
document.addEventListener("click", () => exportMenu.classList.add("hidden"));
window.addEventListener("keydown", (e) => { if (e.key === "Escape") exportMenu.classList.add("hidden"); });
exportMenu.onclick = async (e) => {
  const key = (e.target as HTMLElement).closest<HTMLElement>("[data-export]")?.dataset.export;
  if (!key || !song) return;
  exportMenu.classList.add("hidden");
  const ids = key === "*" ? exportableTracks(song.analysis) : [key];
  const title = song.manifest.title;
  const name = key === "*" ? `${title}.mid` : `${title} - ${INSTRUMENTS[key]?.label.split(" /")[0] ?? key}.mid`;
  const data = buildMidi(song.analysis, ids, title);
  if (!inTauri) { // browser dev mode: download
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data as BlobPart], { type: "audio/midi" }));
    a.download = name; document.body.append(a); a.click(); a.remove();
    return;
  }
  const dest = await pickFile([{ name: "MIDI", extensions: ["mid"] }], true, name);
  if (dest) invoke("save_midi", { dest, data: Array.from(data) })
    .then(() => msg("MIDI exportado")).catch((err) => msg(String(err)));
};

// Editor: analyse a link or a file and save it as .lkey
interface Choice { tracks?: string[]; solo?: string }
const CHOICE_KEY = "listenkey.analysis-choice";

/** Asks what to analyse: a band (separation + chosen instruments) or one solo instrument. */
function chooseInstruments(): Promise<Choice | null> {
  const d = $<HTMLDialogElement>("choose");
  const last: Choice = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? "{}");
  const ids = Object.keys(INSTRUMENTS);
  const dot = (id: string) => `<i style="background:${colorFor(id)}"></i>`;
  $("ch-band").innerHTML = ids.map((id) => `<label><input type="checkbox" value="${id}"
    ${!last.tracks || last.tracks.includes(id) ? "checked" : ""} />${dot(id)}${INSTRUMENTS[id].label}</label>`).join("");
  $("ch-solo").innerHTML = ids.map((id) => `<label><input type="radio" name="ch-solo" value="${id}"
    ${(last.solo ?? "piano") === id ? "checked" : ""} />${dot(id)}${INSTRUMENTS[id].label}</label>`).join("");
  d.querySelector<HTMLInputElement>(`input[name=ch-mode][value=${last.solo ? "solo" : "band"}]`)!.checked = true;
  const update = () => {
    const solo = d.querySelector<HTMLInputElement>("input[name=ch-mode]:checked")!.value === "solo";
    $("ch-band").classList.toggle("off", solo);
    $("ch-solo").classList.toggle("off", !solo);
    const n = d.querySelectorAll("#ch-band input:checked").length;
    $<HTMLButtonElement>("ch-ok").disabled = !solo && n === 0;
    $("ch-note").textContent = solo ? "Os acordes, o tom e o BPM são detectados sempre."
      : n === 0 ? "Marque pelo menos um instrumento."
      : "Os acordes, o tom e o BPM são detectados sempre. Dica: deixar o baixo marcado ajuda a acertar os acordes (fundamental e inversões).";
  };
  d.onchange = update;
  update();
  d.showModal();
  return new Promise((resolve) => {
    const close = (v: Choice | null) => { d.close(); resolve(v); };
    $("ch-cancel").onclick = () => close(null);
    d.oncancel = () => resolve(null);
    $("ch-ok").onclick = () => {
      const solo = d.querySelector<HTMLInputElement>("input[name=ch-mode]:checked")!.value === "solo";
      const c: Choice = solo
        ? { solo: d.querySelector<HTMLInputElement>("input[name=ch-solo]:checked")!.value }
        : { tracks: [...d.querySelectorAll<HTMLInputElement>("#ch-band input:checked")].map((i) => i.value) };
      localStorage.setItem(CHOICE_KEY, JSON.stringify(c));
      close(c);
    };
  });
}

// ---------------------------------------------------------------- engine (bundled or manual)
interface EngineStatus { bundled: boolean; ready: boolean; needs_update: boolean }
const engineCfg = () => {
  const c = JSON.parse(localStorage.getItem("listenkey.engine") ?? "{}");
  return { python: c.python || null, engine_dir: c.engine_dir || null };
};
const manualEngine = () => { const c = engineCfg(); return !!(c.python && c.engine_dir); };

/** Ask, then install the bundled engine's libraries and models. true when ready. */
async function prepareEngine(st: EngineStatus): Promise<boolean> {
  const d = $<HTMLDialogElement>("engine-dlg");
  $("engine-dlg-title").textContent = st.needs_update ? "Atualizar o motor de análise" : "Preparar o motor de análise";
  d.showModal();
  const yes = await new Promise<boolean>((resolve) => {
    $("engine-dlg-yes").onclick = () => { d.close(); resolve(true); };
    $("engine-dlg-no").onclick = () => { d.close(); resolve(false); };
    d.oncancel = () => resolve(false);
  });
  if (!yes) return false;
  progress.open(st.needs_update ? "ATUALIZANDO O MOTOR" : "PREPARANDO O MOTOR (SÓ NA 1ª VEZ)",
    "Baixando as bibliotecas e os modelos do motor de análise (1,5 a 2 GB). Leva de 10 a 30 minutos, " +
    "dependendo da internet. <b>Só acontece uma vez.</b>");
  try {
    await invoke("engine_setup");
    progress.finish(true);
    return true;
  } catch (e) {
    progress.finish(false, String(e));
    return false;
  }
}

/** The app's own engine is used whenever it has one; a manual engine only where it has not (Linux, dev). */
let engineMode: "bundled" | "manual" = "manual";
async function engineReady(): Promise<boolean> {
  const st = await invoke<EngineStatus>("engine_status");
  if (st.bundled) { engineMode = "bundled"; return st.ready || prepareEngine(st); }
  engineMode = "manual";
  if (manualEngine()) return true;
  msg("Para analisar, configure o motor na engrenagem.");
  return false;
}

async function refreshEngineStatus() {
  const section = document.querySelectorAll<HTMLElement>(".engine-cfg");
  if (!inTauri || isMobile) { section.forEach((e) => (e.hidden = true)); return; }
  const st = await invoke<EngineStatus>("engine_status");
  // the engine that comes with the app needs no settings: nothing to show
  section.forEach((e) => (e.hidden = st.bundled));
}

async function analyzeSource(source: string) {
  if (!(await engineReady())) return;
  const cfg = engineMode === "bundled" ? {} : engineCfg();
  const choice = await chooseInstruments();
  if (!choice) return;
  const base = source.startsWith("http") ? "musica" : source.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, "");
  const outLkey = await pickFile([{ name: "Listenkey", extensions: ["lkey"] }], true, `${base}.lkey`);
  if (!outLkey) return;
  msg("");
  progress.open();
  try {
    await invoke("analyze", {
      config: cfg, source, outDir: outLkey.replace(/\.lkey$/i, "") + "_analise",
      outLkey, separate: !choice.solo, tracks: choice.tracks ?? null, solo: choice.solo ?? null,
      title: base === "musica" ? null : base,
    });
    progress.finish(true);
    await load(outLkey);
  } catch (e) { progress.finish(false, String(e)); }
}
$("btn-analyze").onclick = async () => {
  const url = $<HTMLInputElement>("url").value.trim();
  if (url) return analyzeSource(url);
  const f = await pickFile([{ name: "Áudio ou vídeo", extensions: MEDIA_EXT }]);
  if (f) analyzeSource(f);
};
if (inTauri) import("@tauri-apps/api/event").then(({ listen }) => listen<string>("engine-progress", (e) => progress.feed(e.payload)));

// settings
const dlg = $<HTMLDialogElement>("settings");
function renderColors() {
  $("color-list").innerHTML = Object.entries(INSTRUMENTS)
    .map(([id, i]) => `<label>${i.label}<input type="color" data-id="${id}" value="${colorFor(id)}" /></label>`).join("");
}
$("btn-settings").onclick = () => {
  renderColors();
  const cfg = JSON.parse(localStorage.getItem("listenkey.engine") ?? "{}");
  $<HTMLInputElement>("cfg-python").value = cfg.python ?? "";
  refreshEngineStatus();
  $<HTMLInputElement>("cfg-engine").value = cfg.engine_dir ?? "";
  dlg.showModal();
};
$("color-list").oninput = (e) => {
  const inp = e.target as HTMLInputElement;
  setColor(inp.dataset.id!, inp.value);
  if (track) applyTheme(track.id);
};
$("btn-colors-reset").onclick = () => { resetColors(); renderColors(); if (track) applyTheme(track.id); };
$("btn-settings-close").onclick = () => {
  localStorage.setItem("listenkey.engine", JSON.stringify({
    python: $<HTMLInputElement>("cfg-python").value.trim(),
    engine_dir: $<HTMLInputElement>("cfg-engine").value.trim(),
  }));
  dlg.close();
};

window.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (document.querySelector("dialog[open]")) return; // Sobre/Apoie/settings open: no shortcuts
  if (e.code === "Space") { e.preventDefault(); player.toggle(); }
  if (e.code === "F11") { e.preventDefault(); toggleFullscreen(); }
  if (e.code === "ArrowLeft") player.seek(player.time - 5);
  if (e.code === "ArrowRight") player.seek(player.time + 5);
  if (e.code === "Home") player.seek(0);
});

function msg(text: string) { $("progress-msg").textContent = text; }

applyTheme("piano");
setupApoio();
const splash = new Splash(4);
(async () => {
  await splash.step("Carregando a interface...", () => imageReady("/splash.jpg"));
  await splash.step("Preparando o teclado...", () => new Promise(requestAnimationFrame));
  await splash.step("Carregando as fontes...", () => document.fonts.ready);
  await splash.step("Lendo as configurações...", () => {
    const cfg = JSON.parse(localStorage.getItem("listenkey.engine") ?? "{}");
    if (!isMobile && !cfg.python) console.info("motor de análise ainda não configurado");
  });
  await splash.finish();
  if (inTauri && !isMobile) { // opened with a double click on a .lkey
    const file = await invoke<string | null>("initial_file");
    if (file) await load(file).catch((e) => msg(String(e)));
  }
})();
if (new URLSearchParams(location.search).get("dlg")) { // dev screenshots
  const id = new URLSearchParams(location.search).get("dlg")!;
  if (id === "choose") chooseInstruments(); else ($(id) as HTMLDialogElement).showModal();
}
// browser development: ?demo=/demo/raabe&t=42&track=piano
const q = new URLSearchParams(location.search);
if (q.get("progress")) {
  progress.open();
  ["@etapas Preparando o áudio (baixar/converter):3|Separando os instrumentos:15|Transcrevendo o piano:15|Transcrevendo o baixo:12|Transcrevendo a guitarra:4|Transcrevendo metais e cordas:35|Transcrevendo a bateria:2|Detectando acordes, tom e BPM:25|Montando o arquivo .lkey:4",
   "@etapa 1", "@etapa 2", "@pct 64", "separando os instrumentos (Demucs)..."].forEach((m) => progress.feed(m));
  (progress as unknown as { start: number }).start -= 180_000; // pretend 3 min have passed
}
if (q.get("demo")) load(q.get("demo")!).then(() => {
  if (q.get("track")) { $<HTMLSelectElement>("instrument").value = q.get("track")!; selectTrack(q.get("track")!); }
  if (q.get("t")) player.seek(Number(q.get("t")));
  if (q.get("chassis") && track) { setColor(track.id, "#" + q.get("chassis")); applyTheme(track.id); }
});
requestAnimationFrame(frame);
