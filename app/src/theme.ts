// Instrument colour themes. Defaults agreed with the user; editable in settings later.
export const INSTRUMENTS: Record<string, { label: string; color: string }> = {
  piano: { label: "Piano / Teclado", color: "#3BB8F0" },
  guitarra: { label: "Guitarra", color: "#FF4D5A" },
  baixo: { label: "Baixo", color: "#22A06B" },
  bateria: { label: "Bateria", color: "#FF5FA8" },
  metais: { label: "Metais", color: "#B8C0CC" },
  cordas: { label: "Cordas", color: "#E2B84A" },
};

const STORAGE_KEY = "listenkey.colors";

export function colorFor(id: string): string {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
  return saved[id] ?? INSTRUMENTS[id]?.color ?? "#3BB8F0";
}

export function setColor(id: string, color: string) {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
  saved[id] = color;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
}

/** Relative luminance (0 dark .. 1 light) of a #rrggbb colour. */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The instrument's own colour lights the screens (--accent); the user's colour only
 * paints the chassis (--chassis). Text printed on the chassis turns dark on light colours.
 */
export function applyTheme(id: string) {
  const root = document.documentElement.style;
  const accent = INSTRUMENTS[id]?.color ?? "#3BB8F0";
  const chassis = colorFor(id);
  root.setProperty("--accent", accent);
  root.setProperty("--chassis", chassis);
  const light = luminance(chassis) > 0.45;
  root.setProperty("--on-chassis", light ? "#111418" : "#eef3f8");
  root.setProperty("--chassis-shade", light ? "0.10" : "0.25");
}

export function resetColors() { localStorage.removeItem(STORAGE_KEY); }
