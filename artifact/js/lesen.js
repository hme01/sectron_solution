/* Dokumente lesen: pdf.js und Tesseract liegen der App bei und laufen auf diesem Gerät.
   Es wird nichts an andere Dienste geschickt. */
"use strict";

/** Adresse eines mitgelieferten Bausteins; die heruntergeladene Fassung trägt sie in sich (artifact/datei) */
const vendor = async (name) => (window.LohnDatei ? LohnDatei.baustein(name) : new URL(`vendor/${name}`, document.baseURI).href);
let pdfjsLib = null, ocrWorker = null, ocrTimer = 0;

async function pdfjs() {
  if (!pdfjsLib) {
    const lib = await import(await vendor("pdf.js"));
    if (window.LohnDatei) lib.GlobalWorkerOptions.workerPort = await LohnDatei.pdfWorker();
    else lib.GlobalWorkerOptions.workerSrc = await vendor("pdf.worker.js");
    pdfjsLib = lib;
  }
  return pdfjsLib;
}
async function openPdf(bytes) {
  const lib = await pdfjs();
  // eigene Kopie: pdf.js übernimmt den Speicher; Bilddekoder für Scans aus dem Programmordner
  const task = lib.getDocument({ data: bytes.slice(), wasmUrl: window.LohnDatei ? "eingebaut/" : await vendor(""), useWasm: false, isEvalSupported: false, verbosity: 0 });
  const doc = await task.promise;
  return { numPages: doc.numPages, getPage: (n) => doc.getPage(n), destroy: () => task.destroy() };
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`${src} konnte nicht geladen werden.`));
    document.head.append(s);
  });
}
async function ocrEngine() {
  if (ocrWorker) return ocrWorker;
  const load = async () => {
    if (!window.Tesseract) await loadScript(await vendor("tesseract.js"));
    const [code, model] = await Promise.all([fetch(await vendor("ocr-worker.js")).then((r) => r.blob()), fetch(await vendor("ocr-deu.json")).then((r) => r.json())]);
    const data = Uint8Array.from(atob(model.daten), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    try {
      const worker = await Tesseract.createWorker([{ code: model.sprache, data }], 1, { workerPath: url, workerBlobURL: false, corePath: url, cacheMethod: "none", gzip: model.gzip });
      await worker.setParameters({ tessedit_pageseg_mode: "4", preserve_interword_spaces: "1" });
      return worker;
    } finally { URL.revokeObjectURL(url); }
  };
  ocrWorker = load();
  ocrWorker.catch(() => { ocrWorker = null; });
  return ocrWorker;
}
async function recognizeText(canvas) {
  let worker;
  try { worker = await ocrEngine(); }
  catch (e) { console.error(e); throw new C.UserError("Die Texterkennung konnte nicht gestartet werden. Bitte die App neu öffnen und den Import erneut starten."); }
  clearTimeout(ocrTimer);
  const { data } = await worker.recognize(canvas, {}, { text: false, blocks: false, hocr: false, tsv: true });
  // nach einer Minute Ruhe den Speicher der Texterkennung wieder freigeben
  ocrTimer = setTimeout(async () => { const w = ocrWorker; ocrWorker = null; (await w)?.terminate(); }, 60000);
  return data.tsv;
}

function makeCanvas(width, height) {
  return Object.assign(document.createElement("canvas"), { width, height });
}
async function decodeImage(bytes, mime) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime }), { imageOrientation: "from-image" });
  return { width: bmp.width, height: bmp.height, draw: (c, w, h) => { c.drawImage(bmp, 0, 0, w, h); bmp.close(); } };
}
function readFileContent(bytes, progress) {
  return C.extractDocument(bytes, { openPdf, ocr: recognizeText, createCanvas: makeCanvas, decodeImage, progress });
}
