import JSZip from "jszip";

/**
 * Edits the text of a Word document in the browser and writes it back into the same file.
 *
 * Only the paragraphs that were touched are rewritten in word/document.xml. Styles, tables,
 * images, headers and footers stay exactly as they are in the original DOCX.
 */

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const XML_NS = "http://www.w3.org/XML/1998/namespace";

export const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
};

interface Para {
  xml: Element;
  el: HTMLElement;
  marker: HTMLElement;
  body: HTMLElement;
  dirty: boolean;
}

export interface DocxEditor {
  /** Current document, including every edit made so far. */
  toFile: (filename: string) => Promise<File>;
  isDirty: () => boolean;
  destroy: () => void;
}

const isW = (el: Element, name: string): boolean => el.namespaceURI === W && el.localName === name;

const child = (el: Element | null | undefined, name: string): Element | null =>
  el ? (Array.from(el.children).find((c) => isW(c, name)) ?? null) : null;

const val = (el: Element | null | undefined, name = "val"): string | null =>
  el ? el.getAttributeNS(W, name) : null;

export function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const parseXml = (text: string): Document => {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) {
    throw new Error("The Word document could not be read.");
  }
  return doc;
};

/** Runs of a paragraph in reading order, including those inside links. Text boxes are not entered. */
const getRuns = (p: Element): Element[] => {
  const runs: Element[] = [];
  const walk = (el: Element) => {
    for (const c of Array.from(el.children)) {
      if (isW(c, "r")) runs.push(c);
      else if (["hyperlink", "ins", "smartTag", "sdt", "sdtContent"].some((n) => isW(c, n))) walk(c);
    }
  };
  walk(p);
  return runs;
};

const isPlainBreak = (el: Element) => isW(el, "br") && (val(el, "type") ?? "textWrapping") === "textWrapping";

const isTextChild = (el: Element) => isW(el, "t") || isW(el, "tab") || isPlainBreak(el);

/** A run is editable when it holds nothing but text, tabs and line breaks. */
const isTextRun = (run: Element) =>
  Array.from(run.children).every(
    (c) => isW(c, "rPr") || isW(c, "lastRenderedPageBreak") || isTextChild(c)
  );

const runText = (run: Element) =>
  Array.from(run.children)
    .map((c) => (isW(c, "t") ? (c.textContent ?? "") : isW(c, "tab") ? "\t" : isPlainBreak(c) ? "\n" : ""))
    .join("");

const setRunText = (run: Element, text: string) => {
  const doc = run.ownerDocument;
  Array.from(run.children).forEach((c) => {
    if (!isW(c, "rPr")) c.remove();
  });
  for (const part of text.split(/(\n|\t)/)) {
    if (!part) continue;
    if (part === "\n") run.appendChild(doc.createElementNS(W, "w:br"));
    else if (part === "\t") run.appendChild(doc.createElementNS(W, "w:tab"));
    else {
      const t = doc.createElementNS(W, "w:t");
      t.setAttributeNS(XML_NS, "xml:space", "preserve");
      t.textContent = part;
      run.appendChild(t);
    }
  }
};

/** Characters XML 1.0 cannot store, which pasted text sometimes contains. */
// eslint-disable-next-line no-control-regex
const cleanText = (text: string) => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");

/** Applies the text on screen to a copy of the original paragraph. */
const buildParagraph = (para: Para): Element => {
  const p = para.xml.cloneNode(true) as Element;
  const doc = p.ownerDocument;
  const runs = getRuns(p);
  const textByRun = new Map<Element, string>();
  const kept = new Set<Element>();
  const template = runs.find(isTextRun) ?? null;
  let last: Element | null = null;
  let leading = "";

  const newRunAfter = (anchor: Element | null) => {
    const run = doc.createElementNS(W, "w:r");
    const rPr = child(template, "rPr") ?? child(child(p, "pPr"), "rPr");
    if (rPr) {
      const copy = doc.createElementNS(W, "w:rPr");
      Array.from(rPr.children).forEach((c) => {
        if (!["ins", "del", "moveFrom", "moveTo"].includes(c.localName)) copy.appendChild(c.cloneNode(true));
      });
      run.appendChild(copy);
    }
    if (anchor) anchor.after(run);
    else p.appendChild(run);
    kept.add(run);
    return run;
  };

  const addText = (text: string, owner: Element | null) => {
    if (!text) return;
    if (owner) {
      textByRun.set(owner, (textByRun.get(owner) ?? "") + leading + text);
      leading = "";
    } else if (!last) {
      leading += text;
    } else {
      // Text typed outside a run joins the run before it, or gets its own run after an image
      if (!textByRun.has(last)) last = newRunAfter(last);
      textByRun.set(last, (textByRun.get(last) ?? "") + text);
    }
  };

  const walk = (node: Node, owner: Element | null) => {
    if (node.nodeType === 3) {
      addText(cleanText(node.nodeValue ?? ""), owner);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    if (el.tagName === "BR") {
      // The browser leaves a filler <br> in emptied paragraphs
      if (!el.dataset.filler && (para.body.textContent ?? "") !== "") addText("\n", owner);
      return;
    }
    const idx = el.dataset.run;
    const run = idx === undefined ? null : (runs[Number(idx)] ?? null);
    if (run) {
      if (el.dataset.atom) {
        if (leading) {
          const before = newRunAfter(null);
          run.before(before);
          textByRun.set(before, leading);
          leading = "";
        }
        kept.add(run);
        last = run;
        return;
      }
      kept.add(run);
      if (!textByRun.has(run)) textByRun.set(run, "");
      last = run;
    }
    el.childNodes.forEach((c) => walk(c, run ?? owner));
  };
  para.body.childNodes.forEach((c) => walk(c, null));

  if (leading) {
    const run: Element = template ?? newRunAfter(null);
    kept.add(run);
    textByRun.set(run, leading);
  }

  runs.forEach((run) => {
    if (!kept.has(run)) run.remove();
  });
  textByRun.forEach((text, run) => {
    if (runText(run) !== text) setRunText(run, text);
  });
  return p;
};

const HEX = /^[0-9a-f]{6}$/i;

export async function createDocxEditor(
  file: Blob,
  host: HTMLElement,
  onChange: () => void
): Promise<DocxEditor> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new Error("The file is not a valid Word document (.docx).");
  }
  const mainPart = zip.file("word/document.xml");
  if (!mainPart) throw new Error("The file is not a valid Word document (.docx).");

  const xml = parseXml(await mainPart.async("string"));
  const body = child(xml.documentElement, "body");
  if (!body) throw new Error("The Word document is empty.");

  const readPart = async (path: string) => {
    const part = zip.file(path);
    return part ? parseXml(await part.async("string")) : null;
  };
  const [stylesXml, numberingXml, relsXml] = await Promise.all([
    readPart("word/styles.xml"),
    readPart("word/numbering.xml"),
    readPart("word/_rels/document.xml.rels"),
  ]);

  // Images
  const imageUrls = new Map<string, string>();
  if (relsXml) {
    await Promise.all(
      Array.from(relsXml.getElementsByTagNameNS(REL, "Relationship")).map(async (rel) => {
        const target = rel.getAttribute("Target") ?? "";
        const type = IMAGE_TYPES[target.split(".").pop()?.toLowerCase() ?? ""];
        if (!type || rel.getAttribute("TargetMode") === "External") return;
        const part = zip.file(target.startsWith("/") ? target.slice(1) : `word/${target}`);
        if (!part) return;
        const data = await part.async("arraybuffer");
        imageUrls.set(rel.getAttribute("Id") ?? "", URL.createObjectURL(new Blob([data], { type })));
      })
    );
  }

  // Styles
  const styles = new Map<string, Element>();
  let defaultParaStyle: string | null = null;
  if (stylesXml) {
    Array.from(stylesXml.getElementsByTagNameNS(W, "style")).forEach((s) => {
      const id = val(s, "styleId");
      if (!id) return;
      styles.set(id, s);
      if (val(s, "type") === "paragraph" && ["1", "true"].includes(val(s, "default") ?? "")) defaultParaStyle = id;
    });
  }
  const docDefaults = stylesXml?.getElementsByTagNameNS(W, "docDefaults")[0] ?? null;

  /** Style and the styles it is based on, base first. */
  const styleChain = (id: string | null): Element[] => {
    const chain: Element[] = [];
    let current = id ? styles.get(id) : undefined;
    while (current && !chain.includes(current)) {
      chain.unshift(current);
      current = styles.get(val(child(current, "basedOn")) ?? "");
    }
    return chain;
  };

  const applyRunProps = (el: HTMLElement, rPr: Element | null) => {
    if (!rPr) return;
    const isOn = (e: Element) => !["0", "false", "none"].includes(val(e) ?? "");
    for (const c of Array.from(rPr.children)) {
      const v = val(c);
      if (isW(c, "b")) el.style.fontWeight = isOn(c) ? "700" : "400";
      else if (isW(c, "i")) el.style.fontStyle = isOn(c) ? "italic" : "normal";
      else if (isW(c, "u")) el.style.textDecoration = isOn(c) ? "underline" : "none";
      else if (isW(c, "strike") && isOn(c)) el.style.textDecoration = "line-through";
      else if (isW(c, "sz") && Number(v)) el.style.fontSize = `${Number(v) / 2}pt`;
      else if (isW(c, "color") && v && HEX.test(v)) el.style.color = `#${v}`;
      else if (isW(c, "vertAlign") && (v === "superscript" || v === "subscript")) {
        el.style.verticalAlign = v === "superscript" ? "super" : "sub";
        el.style.fontSize = "0.7em";
      } else if (isW(c, "rFonts")) {
        const font = val(c, "ascii");
        if (font) el.style.fontFamily = `"${font.replace(/["\\]/g, "")}", Calibri, Arial, sans-serif`;
      } else if (isW(c, "shd")) {
        const fill = val(c, "fill");
        if (fill && HEX.test(fill)) el.style.backgroundColor = `#${fill}`;
      }
    }
  };

  const applyParaProps = (el: HTMLElement, pPr: Element | null) => {
    if (!pPr) return;
    const align = val(child(pPr, "jc"));
    if (align) {
      el.style.textAlign =
        align === "center" ? "center" : align === "right" || align === "end" ? "right" : align === "both" ? "justify" : "left";
    }
    const spacing = child(pPr, "spacing");
    const before = val(spacing, "before");
    const after = val(spacing, "after");
    if (before) el.style.marginTop = `${Number(before) / 20}pt`;
    if (after) el.style.marginBottom = `${Number(after) / 20}pt`;
    const ind = child(pPr, "ind");
    const left = val(ind, "left") ?? val(ind, "start");
    if (left) el.style.paddingLeft = `${Math.max(0, Number(left) / 20)}pt`;
    const fill = val(child(pPr, "shd"), "fill");
    if (fill && HEX.test(fill)) el.style.backgroundColor = `#${fill}`;
  };

  // Lists
  const getList = (p: Element) => {
    const pPr = child(p, "pPr");
    const sources = [...styleChain(val(child(pPr, "pStyle"))).map((s) => child(s, "pPr")), pPr];
    let numId: string | null = null;
    let level = "0";
    sources.forEach((src) => {
      const numPr = child(src, "numPr");
      if (!numPr) return;
      numId = val(child(numPr, "numId")) ?? numId;
      level = val(child(numPr, "ilvl")) ?? level;
    });
    if (!numId || numId === "0") return null;
    let ordered = false;
    if (numberingXml) {
      const num = Array.from(numberingXml.getElementsByTagNameNS(W, "num")).find((n) => val(n, "numId") === numId);
      const abstractId = val(child(num, "abstractNumId"));
      const abstract = Array.from(numberingXml.getElementsByTagNameNS(W, "abstractNum")).find(
        (n) => val(n, "abstractNumId") === abstractId
      );
      const lvl = Array.from(abstract?.children ?? []).find((l) => isW(l, "lvl") && val(l, "ilvl") === level);
      const format = val(child(lvl, "numFmt"));
      ordered = !!format && format !== "bullet" && format !== "none";
    }
    return { numId: numId as string, level: Number(level) || 0, ordered };
  };

  const paras = new Map<HTMLElement, Para>();
  let changed = false;
  const touch = (para?: Para) => {
    if (para) para.dirty = true;
    changed = true;
    onChange();
  };

  const refreshMarkers = () => {
    const counters = new Map<string, number>();
    host.querySelectorAll<HTMLElement>("[data-para]").forEach((el) => {
      const para = paras.get(el);
      if (!para) return;
      const list = getList(para.xml);
      para.marker.style.display = list ? "" : "none";
      if (!list) return;
      if (!list.ordered) {
        para.marker.textContent = "•";
        return;
      }
      const key = `${list.numId}:${list.level}`;
      const next = (counters.get(key) ?? 0) + 1;
      counters.set(key, next);
      Array.from(counters.keys()).forEach((k) => {
        const [id, lvl] = k.split(":");
        if (id === list.numId && Number(lvl) > list.level) counters.delete(k);
      });
      para.marker.textContent = `${next}.`;
    });
  };

  const renderAtom = (run: Element): HTMLElement => {
    const span = document.createElement("span");
    span.contentEditable = "false";
    span.dataset.atom = "1";
    const blip = run.getElementsByTagNameNS(A, "blip")[0];
    const url = blip ? imageUrls.get(blip.getAttributeNS(R, "embed") ?? "") : undefined;
    if (url) {
      const img = document.createElement("img");
      img.src = url;
      img.alt = "";
      img.draggable = false;
      const width = Number(run.getElementsByTagNameNS(WP, "extent")[0]?.getAttribute("cx"));
      if (width) img.style.width = `${width / 9525}px`;
      img.style.maxWidth = "100%";
      img.style.display = "inline-block";
      span.appendChild(img);
    } else if (Array.from(run.children).some((c) => isW(c, "br"))) {
      span.textContent = "— page break —";
      span.style.cssText = "display:block;text-align:center;font-size:9pt;color:#9ca3af";
    } else {
      span.textContent = runText(run);
    }
    return span;
  };

  /** Browsers need something inside an empty paragraph to place the caret on. */
  const ensureCaretSpot = (el: HTMLElement) => {
    if (el.textContent || el.querySelector("img, br")) return;
    const br = document.createElement("br");
    br.dataset.filler = "1";
    el.appendChild(br);
  };

  const renderPara = (p: Element, fillText = true): Para => {
    const el = document.createElement("div");
    el.dataset.para = "1";
    el.style.cssText = "display:flex;gap:8px;margin:0 0 6pt";
    const marker = document.createElement("span");
    marker.setAttribute("aria-hidden", "true");
    marker.style.cssText = "flex:none;min-width:14px;text-align:right;user-select:none";
    const content = document.createElement("div");
    content.contentEditable = "true";
    content.spellcheck = true;
    content.dataset.body = "1";
    content.setAttribute("role", "textbox");
    content.setAttribute("aria-label", "Paragraph");
    content.style.cssText =
      "flex:1;min-width:0;min-height:1.3em;white-space:pre-wrap;overflow-wrap:anywhere;outline:none;border-radius:3px";
    el.append(marker, content);

    const pPr = child(p, "pPr");
    const styleId = val(child(pPr, "pStyle")) ?? defaultParaStyle;
    styleChain(styleId).forEach((s) => {
      applyParaProps(el, child(s, "pPr"));
      applyRunProps(el, child(s, "rPr"));
    });
    applyParaProps(el, pPr);
    const list = getList(p);
    if (list && !el.style.paddingLeft) el.style.paddingLeft = `${list.level * 18 + 10}pt`;

    if (fillText) {
      getRuns(p).forEach((run, i) => {
        const span = isTextRun(run) ? document.createElement("span") : renderAtom(run);
        span.dataset.run = String(i);
        const rPr = child(run, "rPr");
        styleChain(val(child(rPr, "rStyle"))).forEach((s) => applyRunProps(span, child(s, "rPr")));
        applyRunProps(span, rPr);
        if (!span.dataset.atom) span.textContent = runText(run);
        content.appendChild(span);
      });
      ensureCaretSpot(content);
    }

    const para: Para = { xml: p, el, marker, body: content, dirty: false };
    paras.set(el, para);
    return para;
  };

  const renderTable = (tbl: Element): HTMLElement => {
    const wrap = document.createElement("div");
    wrap.style.cssText = "overflow-x:auto;margin:6pt 0 10pt";
    const table = document.createElement("table");
    table.style.cssText = "width:100%;border-collapse:collapse";
    wrap.appendChild(table);
    for (const row of Array.from(tbl.children).filter((c) => isW(c, "tr"))) {
      const tr = document.createElement("tr");
      for (const cell of Array.from(row.children).filter((c) => isW(c, "tc"))) {
        const td = document.createElement("td");
        td.style.cssText = "border:1px solid #d1d5db;padding:5px 8px;vertical-align:top";
        const tcPr = child(cell, "tcPr");
        td.colSpan = Number(val(child(tcPr, "gridSpan"))) || 1;
        const fill = val(child(tcPr, "shd"), "fill");
        if (fill && HEX.test(fill)) td.style.backgroundColor = `#${fill}`;
        renderBlocks(cell, td);
        tr.appendChild(td);
      }
      table.appendChild(tr);
    }
    return wrap;
  };

  const renderBlocks = (parent: Element, target: HTMLElement) => {
    for (const block of Array.from(parent.children)) {
      if (isW(block, "p")) target.appendChild(renderPara(block).el);
      else if (isW(block, "tbl")) target.appendChild(renderTable(block));
      else if (isW(block, "sdt")) {
        const content = child(block, "sdtContent");
        if (content) renderBlocks(content, target);
      }
    }
  };

  const placeCaret = (node: Node, offset: number) => {
    const range = document.createRange();
    range.setStart(node, offset);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  };

  const splitPara = (para: Para) => {
    const sel = window.getSelection();
    if (!sel?.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (!para.body.contains(range.startContainer) || !para.body.contains(range.endContainer)) return;
    range.deleteContents();
    range.setEnd(para.body, para.body.childNodes.length);
    const rest = range.extractContents();

    const copy = para.xml.cloneNode(true) as Element;
    Array.from(copy.attributes).forEach((a) => {
      if (a.localName === "paraId" || a.localName === "textId") copy.removeAttributeNode(a);
    });
    child(child(copy, "pPr"), "sectPr")?.remove();
    ["bookmarkStart", "bookmarkEnd"].forEach((n) =>
      Array.from(copy.getElementsByTagNameNS(W, n)).forEach((b) => b.remove())
    );
    para.xml.after(copy);

    const next = renderPara(copy, false);
    next.body.appendChild(rest);
    ensureCaretSpot(para.body);
    ensureCaretSpot(next.body);
    para.el.after(next.el);
    para.dirty = true;
    next.dirty = true;
    refreshMarkers();
    next.body.focus();
    placeCaret(next.body, 0);
    touch();
  };

  /** Joins `next` onto the end of `para`, as Backspace and Delete do in Word. */
  const mergeParas = (para: Para, next: Para) => {
    const offset = getRuns(para.xml).length;
    Array.from(next.xml.children).forEach((c) => {
      if (!isW(c, "pPr")) para.xml.appendChild(c);
    });
    next.xml.remove();
    para.body.querySelectorAll("br[data-filler]").forEach((b) => b.remove());
    next.body.querySelectorAll("br[data-filler]").forEach((b) => b.remove());
    next.body.querySelectorAll<HTMLElement>("[data-run]").forEach((s) => {
      s.dataset.run = String(Number(s.dataset.run) + offset);
    });
    const caret = para.body.childNodes.length;
    para.body.append(...Array.from(next.body.childNodes));
    paras.delete(next.el);
    next.el.remove();
    ensureCaretSpot(para.body);
    refreshMarkers();
    para.body.focus();
    placeCaret(para.body, Math.min(caret, para.body.childNodes.length));
    touch(para);
  };

  /** Neighbour in the same cell or body, with nothing such as a table between the two in the file. */
  const neighbour = (para: Para, dir: "previous" | "next"): Para | null => {
    const el = dir === "previous" ? para.el.previousElementSibling : para.el.nextElementSibling;
    const other = el ? paras.get(el as HTMLElement) : undefined;
    if (!other || other.xml.parentNode !== para.xml.parentNode) return null;
    const removed = dir === "previous" ? para : other;
    // A paragraph that ends a section carries its page setup, so it must stay
    return child(child(removed.xml, "pPr"), "sectPr") ? null : other;
  };

  const caretAtEdge = (para: Para, edge: "start" | "end") => {
    const sel = window.getSelection();
    if (!sel?.rangeCount || !sel.isCollapsed) return false;
    const range = sel.getRangeAt(0).cloneRange();
    if (edge === "start") range.setStart(para.body, 0);
    else range.setEnd(para.body, para.body.childNodes.length);
    const part = range.cloneContents();
    return !part.textContent && !part.querySelector("img, br:not([data-filler])");
  };

  const paraOf = (target: EventTarget | null): Para | null => {
    const el = target instanceof Element ? target.closest<HTMLElement>("[data-para]") : null;
    return el ? (paras.get(el) ?? null) : null;
  };

  const onInput = (e: Event) => {
    const para = paraOf(e.target);
    if (!para) return;
    ensureCaretSpot(para.body);
    touch(para);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const para = paraOf(e.target);
    if (!para || e.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      splitPara(para);
    } else if (e.key === "Backspace" && caretAtEdge(para, "start")) {
      const prev = neighbour(para, "previous");
      if (prev) {
        e.preventDefault();
        mergeParas(prev, para);
      }
    } else if (e.key === "Delete" && caretAtEdge(para, "end")) {
      const next = neighbour(para, "next");
      if (next) {
        e.preventDefault();
        mergeParas(para, next);
      }
    }
  };

  // Formatting is not written back, so do not let the browser show formatting that would be lost
  const onBeforeInput = (e: InputEvent) => {
    if (e.inputType.startsWith("format") || e.inputType === "insertFromDrop") e.preventDefault();
  };

  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    const text = (e.clipboardData?.getData("text/plain") ?? "").replace(/\s*\r?\n\s*/g, " ");
    if (text) document.execCommand("insertText", false, text);
  };

  renderBlocks(body, host);
  refreshMarkers();
  const defaultsRPr = child(child(docDefaults, "rPrDefault"), "rPr");
  applyRunProps(host, defaultsRPr);
  host.addEventListener("input", onInput);
  host.addEventListener("keydown", onKeyDown);
  host.addEventListener("beforeinput", onBeforeInput);
  host.addEventListener("paste", onPaste);

  return {
    isDirty: () => changed,
    toFile: async (filename) => {
      const swaps: [Element, Element][] = [];
      let content: string;
      try {
        paras.forEach((para) => {
          if (!para.dirty) return;
          const updated = buildParagraph(para);
          para.xml.replaceWith(updated);
          swaps.push([updated, para.xml]);
        });
        content = new XMLSerializer().serializeToString(xml);
      } finally {
        // The original paragraphs stay in memory because the runs on screen refer to them by index
        swaps.forEach(([updated, original]) => updated.replaceWith(original));
      }
      if (!content.startsWith("<?xml")) {
        content = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${content}`;
      }
      zip.file("word/document.xml", content);
      const blob = await zip.generateAsync({ type: "blob", mimeType: DOCX_MIME, compression: "DEFLATE" });
      return new File([blob], filename, { type: DOCX_MIME });
    },
    destroy: () => {
      host.removeEventListener("input", onInput);
      host.removeEventListener("keydown", onKeyDown);
      host.removeEventListener("beforeinput", onBeforeInput);
      host.removeEventListener("paste", onPaste);
      host.replaceChildren();
      host.removeAttribute("style");
      paras.clear();
      imageUrls.forEach((url) => URL.revokeObjectURL(url));
    },
  };
}
