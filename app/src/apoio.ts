// Authorship notice + "Apoie o Listenkey" (Pix), following Rpjunior's standard
// (PADRAO-AUTORIA-APOIO.md). Everything that may change lives in APOIO.
import qrcode from "qrcode-generator";
import { inTauri } from "./lkey";

export const APOIO = {
  app: "Listenkey",
  versao: "1.0.0",
  ano: "2026",
  repo: "github.com/rpjuniordev/listenkey",
  // license paragraph shown in "Sobre" (GPL-3.0 assumed until the license is chosen)
  licenca: "Software livre sob a licença GNU GPL v3.0: pode ser usado, estudado e modificado. " +
    "Quem distribuir o Listenkey, mesmo modificado, tem que manter os créditos e entregar o " +
    "código-fonte sob a mesma licença.",
  chave: "0c4bccea-d8e2-4860-ad8f-464a010a6acf", // empty = support button hidden
  nome: "RONALDO JR",
  cidade: "BRASIL",
};

export const AVISO = `${APOIO.app} © ${APOIO.ano} Ronaldo Jr (rpjuniordev). Versão oficial e ` +
  `gratuita só em ${APOIO.repo}. Se te cobraram por ele, você pagou por algo gratuito.`;

/** Static Pix BR Code (no amount: the payer types any value). */
export function pixCopiaECola({ chave, nome, cidade }: { chave: string; nome: string; cidade: string }) {
  const limpar = (s: string, n: number) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, "").toUpperCase().slice(0, n);
  const campo = (id: string, v: string) => id + String(v.length).padStart(2, "0") + v;
  const conta = campo("00", "br.gov.bcb.pix") + campo("01", chave.trim());
  const s = campo("00", "01") + campo("26", conta) + campo("52", "0000") + campo("53", "986") +
    campo("58", "BR") + campo("59", limpar(nome, 25)) + campo("60", limpar(cidade, 15)) +
    campo("62", campo("05", "***")) + "6304";
  let crc = 0xffff; // CRC16-CCITT (poly 0x1021, init 0xFFFF)
  for (const ch of new TextEncoder().encode(s)) {
    crc ^= ch << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return s + crc.toString(16).toUpperCase().padStart(4, "0");
}

async function abrirSite() {
  const url = `https://${APOIO.repo}`; // fixed address, never taken from the screen
  if (inTauri) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else window.open(url, "_blank", "noopener");
}

async function copiar(btn: HTMLButtonElement, texto: string, ok: string) {
  const antes = btn.textContent;
  try { await navigator.clipboard.writeText(texto); btn.textContent = ok; }
  catch { btn.textContent = "Não deu para copiar"; }
  setTimeout(() => (btn.textContent = antes), 2000);
}

export function setupApoio() {
  const $ = (id: string) => document.getElementById(id)!;
  const sobre = $("sobre") as HTMLDialogElement;
  const apoie = $("apoie") as HTMLDialogElement;
  const temChave = APOIO.chave.trim() !== "";

  // Sobre
  $("sobre-versao").textContent = `versão ${APOIO.versao}`;
  $("sobre-aviso").textContent = AVISO;
  $("sobre-licenca").textContent = APOIO.licenca;
  $("sobre-site").textContent = APOIO.repo;
  $("sobre-site").onclick = (e) => { e.preventDefault(); abrirSite(); };
  $("btn-sobre").onclick = () => sobre.showModal();
  $("btn-sobre-fechar").onclick = () => sobre.close();

  // Apoie
  document.querySelectorAll<HTMLElement>(".btn-apoie").forEach((b) => {
    b.hidden = !temChave;
    b.onclick = () => { sobre.close(); apoie.showModal(); };
  });
  if (temChave) {
    const codigo = pixCopiaECola(APOIO);
    const qr = qrcode(0, "M"); qr.addData(codigo); qr.make();
    $("apoie-qr").innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    $("apoie-chave").textContent = APOIO.chave;
    const bChave = $("btn-copiar-chave") as HTMLButtonElement;
    const bCodigo = $("btn-copiar-codigo") as HTMLButtonElement;
    bChave.onclick = () => copiar(bChave, APOIO.chave, "Chave copiada ✓");
    bCodigo.onclick = () => copiar(bCodigo, codigo, "Código copiado ✓");
  }
  $("btn-apoie-fechar").onclick = () => apoie.close();
}
