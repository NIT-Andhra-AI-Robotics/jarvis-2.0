// JARVIS knowledge base UI: uploads, file explorer, grounded chat, source viewer.
// All document text is inserted as text nodes, never as HTML.

const $ = (id) => document.getElementById(id);

const ICONS = {
  chevron: '<path d="m9 6 6 6-6 6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  open: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  move: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M10 13h6M14 11l2 2-2 2"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  ask: '<path d="M4 5h16v11H9l-5 4z"/>',
  retry: '<path d="M4 4v6h6"/><path d="M20 12a8 8 0 0 0-14.9-4L4 10"/>',
};

function svg(name) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = ICONS[name];
  return el;
}

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") el.className = value;
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "dataset") Object.assign(el.dataset, value);
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

// replaceChildren() would render null as the text "null", so drop empty values first.
function fill(el, ...children) {
  el.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
}

function fileIcon(ext, small = false) {
  const kind = (ext || "").replace(".", "").toLowerCase();
  return h("span", { class: `ficon ${kind}${small ? " sm" : ""}`, "aria-hidden": "true" }, small ? "" : kind.toUpperCase());
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatDate(seconds) {
  const date = new Date(seconds * 1000);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString([], { month: "short", day: "numeric", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

const STAGES = { queued: "Queued", extracting: "Extracting text", chunking: "Chunking", embedding: "Embedding", indexing: "Indexing" };

// ---------------------------------------------------------------- API
async function api(method, url, body) {
  const options = { method, headers: { "X-Jarvis-Request": "1" } };
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || `Request failed (${response.status})`);
  return data;
}

// ---------------------------------------------------------------- state
const state = {
  folders: [],
  documents: [],
  stats: { total_documents: 0, total_chunks: 0 },
  config: { extensions: [".pdf", ".docx", ".pptx", ".txt"], max_upload_mb: 50 },
  expanded: new Set(JSON.parse(localStorage.getItem("kb.expanded") || "[]")),
  selectedFolder: null,
  search: "",
  uploads: [],
  messages: [],
  scope: null,
  asking: false,
  viewer: null,
};
const docById = (id) => state.documents.find((d) => d.id === id);
const folderById = (id) => state.folders.find((f) => f.id === id);

function folderPath(id) {
  const names = [];
  const seen = new Set();
  while (id && !seen.has(id)) {
    seen.add(id);
    const folder = folderById(id);
    if (!folder) break;
    names.unshift(folder.name);
    id = folder.parent_id;
  }
  return names;
}

function saveExpanded() {
  localStorage.setItem("kb.expanded", JSON.stringify([...state.expanded]));
}

// ---------------------------------------------------------------- toast & modal
let toastTimer;
function toast(message, error = false) {
  const el = $("toast");
  el.textContent = message;
  el.className = `toast${error ? " error" : ""}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3200);
}

function modal(build) {
  return new Promise((resolve) => {
    const backdrop = $("modal");
    const close = (value) => {
      backdrop.hidden = true;
      fill(backdrop, );
      document.removeEventListener("keydown", onKey);
      resolve(value);
    };
    const onKey = (event) => { if (event.key === "Escape") close(null); };
    const box = h("div", { class: "modal", role: "dialog", "aria-modal": "true" });
    build(box, close);
    fill(backdrop, box);
    backdrop.hidden = false;
    backdrop.onclick = (event) => { if (event.target === backdrop) close(null); };
    document.addEventListener("keydown", onKey);
    (box.querySelector("input, .primary, .danger") || box).focus();
  });
}

function promptName(title, value = "", action = "Save") {
  return modal((box, close) => {
    const input = h("input", { type: "text", value, maxlength: 200 });
    const form = h("form", {
      onsubmit: (event) => { event.preventDefault(); if (input.value.trim()) close(input.value.trim()); },
    },
      h("h3", {}, title),
      input,
      h("div", { class: "modal-actions" },
        h("button", { type: "button", class: "btn", onclick: () => close(null) }, "Cancel"),
        h("button", { type: "submit", class: "btn primary" }, action)),
    );
    box.append(form);
    setTimeout(() => input.select());
  });
}

function confirmAction(title, text, action = "Delete") {
  return modal((box, close) => {
    box.append(
      h("h3", {}, title),
      h("p", {}, text),
      h("div", { class: "modal-actions" },
        h("button", { class: "btn", onclick: () => close(false) }, "Cancel"),
        h("button", { class: "btn danger", onclick: () => close(true) }, action)),
    );
  });
}

function pickFolder(title, current, exclude = new Set()) {
  return modal((box, close) => {
    let chosen = current || "";
    const list = h("div", { class: "folder-pick" });
    const add = (id, label, depth) => {
      const button = h("button", {
        type: "button",
        class: chosen === id ? "on" : "",
        style: `padding-left:${8 + depth * 16}px`,
        onclick: () => { chosen = id; list.querySelectorAll("button").forEach((b) => b.classList.remove("on")); button.classList.add("on"); },
        ondblclick: () => close(id),
      }, svg("folder"), label);
      list.append(button);
    };
    add("", "All documents", 0);
    const walk = (parent, depth) => {
      for (const folder of state.folders.filter((f) => (f.parent_id || null) === parent && !exclude.has(f.id))) {
        add(folder.id, folder.name, depth);
        walk(folder.id, depth + 1);
      }
    };
    walk(null, 1);
    box.append(
      h("h3", {}, title), list,
      h("div", { class: "modal-actions" },
        h("button", { class: "btn", onclick: () => close(null) }, "Cancel"),
        h("button", { class: "btn primary", onclick: () => close(chosen) }, "Move here")),
    );
  });
}

// ---------------------------------------------------------------- popup menu
let openMenu = null;
function closeMenu() {
  if (!openMenu) return;
  openMenu.anchor.setAttribute("aria-expanded", "false");
  openMenu.el.remove();
  openMenu = null;
}
function showMenu(anchor, items) {
  closeMenu();
  const el = h("div", { class: "menu-pop", role: "menu" });
  for (const item of items) {
    if (item === "-") { el.append(h("hr")); continue; }
    el.append(h("button", {
      role: "menuitem", class: item.danger ? "danger" : "",
      onclick: (event) => { event.stopPropagation(); closeMenu(); item.run(); },
    }, svg(item.icon), item.label));
  }
  document.body.append(el);
  const rect = anchor.getBoundingClientRect();
  const width = el.offsetWidth, height = el.offsetHeight;
  el.style.left = `${Math.max(8, Math.min(rect.right - width, innerWidth - width - 8))}px`;
  el.style.top = `${rect.bottom + height + 8 > innerHeight ? rect.top - height - 4 : rect.bottom + 4}px`;
  anchor.setAttribute("aria-expanded", "true");
  openMenu = { el, anchor };
  el.querySelector("button")?.focus();
}
document.addEventListener("click", closeMenu);
document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeMenu(); });
addEventListener("resize", closeMenu);

// ---------------------------------------------------------------- data refresh
let pollTimer = null;
async function refresh() {
  try {
    const data = await api("GET", "/api/kb");
    Object.assign(state, { folders: data.folders, documents: data.documents, stats: data.stats, config: data.config });
    if (state.selectedFolder && !folderById(state.selectedFolder)) state.selectedFolder = null;
    if (state.scope && !folderById(state.scope)) state.scope = null;
    syncUploads();
    renderAll();
  } catch (error) {
    toast(`Can't reach JARVIS: ${error.message}`, true);
  }
  schedulePoll();
}

function schedulePoll() {
  clearTimeout(pollTimer);
  const busy = state.documents.some((d) => d.status === "processing") || state.uploads.some((u) => u.status === "uploading");
  pollTimer = setTimeout(refresh, busy ? 900 : 15000);
}

function renderAll() {
  renderStats();
  renderUploads();
  renderTree();
  renderScope();
  if (!state.messages.length) renderMessages();
}

function renderStats() {
  const { total_documents: docs, total_chunks: chunks } = state.stats;
  $("doc-count").textContent = docs;
  const llm = state.config.model;
  fill($("kb-stats"), 
    h("span", { class: "pill" }, h("b", {}, docs), docs === 1 ? " document" : " documents",
      h("span", { class: "pill-extra" }, h("span", { class: "sep" }, " · "), h("b", {}, chunks), " passages indexed")),
    llm ? h("span", {
      class: "pill",
      title: state.config.llm_configured
        ? `Answers by ${llm} · embeddings: ${state.config.embedder}`
        : "No Anthropic credentials found. Answers show the most relevant passages only. Set ANTHROPIC_API_KEY and restart.",
    }, h("span", { class: `dot${state.config.llm_configured ? "" : " off"}` }), state.config.llm_configured ? llm : "Passages only (no API key)") : null,
  );
  const target = state.selectedFolder ? folderPath(state.selectedFolder).join(" / ") : null;
  fill($("upload-target"), ...(target ? ["Uploading to ", h("b", {}, target)] : []));
  $("dz-hint").textContent = `${state.config.extensions.map((e) => e.slice(1).toUpperCase()).join(", ")} · up to ${state.config.max_upload_mb} MB`;
}

// ---------------------------------------------------------------- uploads
let uploadSeq = 0;
function startUpload(file) {
  const ext = `.${file.name.split(".").pop().toLowerCase()}`;
  const item = { id: ++uploadSeq, name: file.name, size: file.size, ext, status: "uploading", progress: 0, error: "", docId: null, xhr: null };
  state.uploads.unshift(item);
  if (!state.config.extensions.includes(ext)) {
    fail(item, "Unsupported type. Use PDF, DOCX, PPTX or TXT.");
    return;
  }
  if (file.size > state.config.max_upload_mb * 1024 * 1024) {
    fail(item, `Larger than ${state.config.max_upload_mb} MB.`);
    return;
  }
  if (file.size === 0) {
    fail(item, "The file is empty.");
    return;
  }
  const form = new FormData();
  form.append("file", file);
  if (state.selectedFolder) form.append("folder_id", state.selectedFolder);
  const xhr = new XMLHttpRequest();
  item.xhr = xhr;
  xhr.open("POST", "/api/documents");
  xhr.setRequestHeader("X-Jarvis-Request", "1");
  xhr.upload.onprogress = (event) => {
    if (event.lengthComputable) { item.progress = event.loaded / event.total; renderUploads(); }
  };
  xhr.onload = () => {
    let data = {};
    try { data = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
    if (xhr.status === 201) {
      item.status = "processing";
      item.docId = data.id;
      item.progress = 0;
      refresh();
    } else {
      fail(item, data.error?.message || `Upload failed (${xhr.status}).`);
    }
  };
  xhr.onerror = () => fail(item, "Network error during upload.");
  xhr.onabort = () => { item.status = "cancelled"; finish(item); };
  xhr.send(form);
  renderUploads();
  schedulePoll();
}

function fail(item, message) {
  item.status = "failed";
  item.error = message;
  renderUploads();
}

function finish(item, delay = 2500) {
  renderUploads();
  setTimeout(() => {
    state.uploads = state.uploads.filter((u) => u !== item);
    renderUploads();
  }, delay);
}

function syncUploads() {
  for (const item of state.uploads) {
    if (item.status !== "processing" || !item.docId) continue;
    const doc = docById(item.docId);
    if (!doc) { item.status = "cancelled"; finish(item); }
    else if (doc.status === "completed") { item.status = "completed"; item.progress = 1; finish(item, 4000); }
    else if (doc.status === "failed") { item.status = "failed"; item.error = doc.error || "Processing failed."; }
    else { item.progress = doc.progress; item.stage = doc.stage; }
  }
}

async function cancelUpload(item) {
  if (item.status === "uploading") item.xhr?.abort();
  else if (item.status === "processing" && item.docId) {
    try { await api("POST", `/api/documents/${item.docId}/cancel`); item.status = "cancelled"; finish(item); refresh(); }
    catch (error) { toast(error.message, true); }
  } else {
    state.uploads = state.uploads.filter((u) => u !== item);
    renderUploads();
  }
}

function renderUploads() {
  const list = $("uploads");
  fill(list, state.uploads.map((item) => {
    const percent = Math.round((item.progress || 0) * 100);
    const label = {
      uploading: `Uploading ${percent}%`,
      processing: `Processing · ${STAGES[item.stage] || "Queued"}${item.stage === "embedding" ? ` ${percent}%` : ""}`,
      completed: "Completed · added to knowledge base",
      failed: item.error || "Failed",
      cancelled: "Cancelled",
    }[item.status];
    const active = item.status === "uploading" || item.status === "processing";
    return h("li", { class: `upload${active ? "" : " done"}` },
      fileIcon(item.ext),
      h("div", { style: "min-width:0" },
        h("div", { class: "upload-name", title: item.name }, item.name),
        h("div", { class: "upload-meta" },
          h("span", {}, item.ext.slice(1).toUpperCase()), h("span", {}, "·"), h("span", {}, formatSize(item.size)), h("span", {}, "·"),
          h("span", { class: `state-${item.status}` }, label))),
      h("button", {
        class: "icon-btn", title: active ? "Cancel upload" : "Dismiss", "aria-label": active ? `Cancel ${item.name}` : `Dismiss ${item.name}`,
        onclick: () => cancelUpload(item),
      }, svg("x")),
      item.status === "cancelled" ? null : h("div", { class: `bar ${item.status}` },
        h("span", { style: `width:${item.status === "failed" ? 100 : item.status === "completed" ? 100 : Math.max(3, percent)}%` })),
    );
  }));
}

function bindDropzone() {
  const zone = $("dropzone");
  const input = $("file-input");
  input.addEventListener("change", () => { [...input.files].forEach(startUpload); input.value = ""; });
  const stop = (event) => { event.preventDefault(); event.stopPropagation(); };
  ["dragenter", "dragover"].forEach((type) => zone.addEventListener(type, (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    stop(event); zone.classList.add("over");
  }));
  ["dragleave", "drop"].forEach((type) => zone.addEventListener(type, (event) => { stop(event); zone.classList.remove("over"); }));
  zone.addEventListener("drop", (event) => [...(event.dataTransfer?.files || [])].forEach(startUpload));
  // Dropping files anywhere else on the page uploads them too.
  addEventListener("dragover", (event) => event.preventDefault());
  addEventListener("drop", (event) => {
    event.preventDefault();
    [...(event.dataTransfer?.files || [])].forEach(startUpload);
  });
}

// ---------------------------------------------------------------- explorer tree
let dragDoc = null;

function docRow(doc, showPath = false) {
  const meta = [h("span", {}, doc.ext.slice(1).toUpperCase()), h("span", { class: "sep" }, "·"), h("span", {}, formatSize(doc.size)), h("span", { class: "sep" }, "·"), h("span", {}, formatDate(doc.created_at))];
  if (showPath && doc.folder_id) meta.push(h("span", { class: "sep" }, "·"), h("span", {}, folderPath(doc.folder_id).join(" / ")));
  let badge;
  if (doc.status === "processing") badge = h("span", { class: "badge processing" }, `${STAGES[doc.stage] || "Processing"} ${Math.round(doc.progress * 100)}%`);
  else if (doc.status === "failed") badge = h("span", { class: "badge failed", title: doc.error || "" }, "Failed");
  else badge = h("span", { class: "badge completed", title: `${doc.chunk_count} passages indexed` }, "Indexed");
  const menu = h("button", {
    class: "icon-btn menu", "aria-label": `Actions for ${doc.name}`, "aria-haspopup": "menu", "aria-expanded": "false",
    onclick: (event) => { event.stopPropagation(); showMenu(menu, docMenu(doc)); },
  }, svg("more"));
  const row = h("div", {
    class: `row doc${state.viewer?.doc?.id === doc.id ? " selected" : ""}`, role: "treeitem", tabindex: 0, draggable: "true",
    title: doc.status === "failed" ? doc.error : doc.name,
    onclick: () => openDocument(doc.id),
    onkeydown: (event) => { if (event.key === "Enter") openDocument(doc.id); },
    ondragstart: (event) => { dragDoc = doc.id; row.classList.add("dragging"); event.dataTransfer.setData("text/x-jarvis-doc", doc.id); event.dataTransfer.effectAllowed = "move"; },
    ondragend: () => { dragDoc = null; row.classList.remove("dragging"); },
  },
    h("span", { class: "chev-space" }),
    fileIcon(doc.ext),
    h("div", { class: "row-main" }, h("div", { class: "row-name" }, doc.name), h("div", { class: "row-meta" }, ...meta)),
    badge, menu);
  return row;
}

function docMenu(doc) {
  const items = [];
  if (doc.status === "completed") items.push({ icon: "open", label: "Open", run: () => openDocument(doc.id) });
  items.push(
    { icon: "edit", label: "Rename", run: () => renameDocument(doc) },
    { icon: "move", label: "Move to…", run: () => moveDocument(doc) },
    { icon: "download", label: "Download original", run: () => { location.href = `/api/documents/${doc.id}/file?download=1`; } },
  );
  if (doc.status === "processing") items.push({ icon: "x", label: "Cancel processing", run: () => api("POST", `/api/documents/${doc.id}/cancel`).then(refresh, (e) => toast(e.message, true)) });
  items.push("-", { icon: "trash", label: "Delete", danger: true, run: () => deleteDocument(doc) });
  return items;
}

function folderRow(folder, depth) {
  const open = state.expanded.has(folder.id) || Boolean(state.search);
  const count = state.documents.filter((d) => d.folder_id === folder.id).length;
  const menu = h("button", {
    class: "icon-btn menu", "aria-label": `Actions for folder ${folder.name}`, "aria-haspopup": "menu", "aria-expanded": "false",
    onclick: (event) => { event.stopPropagation(); showMenu(menu, folderMenu(folder)); },
  }, svg("more"));
  const row = h("div", {
    class: `row folder${open ? " open" : ""}${state.selectedFolder === folder.id ? " selected" : ""}`,
    role: "treeitem", tabindex: 0, "aria-expanded": String(open),
    onclick: () => selectFolder(folder.id, true),
    onkeydown: (event) => {
      if (event.key === "Enter") selectFolder(folder.id, true);
      if (event.key === "ArrowRight") { state.expanded.add(folder.id); saveExpanded(); renderTree(); }
      if (event.key === "ArrowLeft") { state.expanded.delete(folder.id); saveExpanded(); renderTree(); }
    },
  },
    svg("chevron"),
    h("span", { class: "folder-icon" }, svg("folder")),
    h("div", { class: "row-main" }, h("div", { class: "row-name" }, folder.name)),
    h("span", { class: "folder-count" }, count || ""),
    menu);
  row.firstChild.classList.add("chev");
  dropTarget(row, folder.id);
  return row;
}

function folderMenu(folder) {
  return [
    { icon: "plus", label: "New subfolder", run: () => createFolder(folder.id) },
    { icon: "ask", label: "Ask about this folder", run: () => { state.scope = folder.id; renderScope(); $("question").focus(); } },
    { icon: "edit", label: "Rename", run: () => renameFolder(folder) },
    { icon: "move", label: "Move to…", run: () => moveFolder(folder) },
    "-",
    { icon: "trash", label: "Delete folder", danger: true, run: () => deleteFolder(folder) },
  ];
}

function dropTarget(row, folderId) {
  row.addEventListener("dragover", (event) => {
    if (!dragDoc) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    row.classList.add("drop-target");
  });
  row.addEventListener("dragleave", () => row.classList.remove("drop-target"));
  row.addEventListener("drop", (event) => {
    if (!dragDoc) return;
    event.preventDefault();
    event.stopPropagation();
    row.classList.remove("drop-target");
    const doc = docById(dragDoc);
    if (doc && (doc.folder_id || null) !== folderId) updateDocument(doc, { folder_id: folderId }, `Moved to ${folderId ? folderById(folderId).name : "All documents"}`);
  });
}

function selectFolder(id, toggle = false) {
  if (toggle && id) {
    if (state.selectedFolder === id && state.expanded.has(id)) state.expanded.delete(id);
    else state.expanded.add(id);
    saveExpanded();
  }
  state.selectedFolder = id;
  renderTree();
  renderStats();
}

function renderTree() {
  const tree = $("tree");
  const query = state.search.trim().toLowerCase();
  if (query) {
    const docs = state.documents.filter((d) => d.name.toLowerCase().includes(query) || folderPath(d.folder_id).join(" ").toLowerCase().includes(query));
    const folders = state.folders.filter((f) => f.name.toLowerCase().includes(query));
    fill(tree, 
      ...folders.map((f) => folderRow(f, 0)),
      ...docs.map((d) => docRow(d, true)),
      !docs.length && !folders.length ? h("div", { class: "empty-tree" }, `No documents match “${state.search.trim()}”.`) : null,
    );
    return;
  }
  const root = h("div", {
    class: `row root${state.selectedFolder === null ? " selected" : ""}`, role: "treeitem", tabindex: 0,
    onclick: () => selectFolder(null), onkeydown: (event) => { if (event.key === "Enter") selectFolder(null); },
  }, h("span", { class: "chev-space" }), h("span", { class: "folder-icon" }, svg("folder")), h("div", { class: "row-main" }, h("div", { class: "row-name" }, "All documents")),
    h("span", { class: "folder-count" }, state.documents.length || ""));
  dropTarget(root, null);
  const build = (parent, depth) => {
    const nodes = [];
    for (const folder of state.folders.filter((f) => (f.parent_id || null) === parent)) {
      nodes.push(folderRow(folder, depth));
      if (state.expanded.has(folder.id)) nodes.push(h("div", { class: "children", role: "group" }, build(folder.id, depth + 1)));
    }
    for (const doc of state.documents.filter((d) => (d.folder_id || null) === parent).sort((a, b) => a.name.localeCompare(b.name))) {
      nodes.push(docRow(doc));
    }
    return nodes;
  };
  const items = build(null, 0);
  fill(tree, root, ...items, state.documents.length || state.folders.length ? null
    : h("div", { class: "empty-tree" }, "No documents yet. Upload a PDF, Word, PowerPoint or text file to build your knowledge base."));
}

// ---------------------------------------------------------------- explorer actions
async function updateDocument(doc, changes, message) {
  try {
    await api("PATCH", `/api/documents/${doc.id}`, changes);
    if (message) toast(message);
    await refresh();
  } catch (error) { toast(error.message, true); }
}

async function renameDocument(doc) {
  const stem = doc.name.endsWith(doc.ext) ? doc.name.slice(0, -doc.ext.length) : doc.name;
  const name = await promptName("Rename document", stem, "Rename");
  if (name && name !== stem) updateDocument(doc, { name }, "Renamed");
}

async function moveDocument(doc) {
  const target = await pickFolder(`Move “${doc.name}”`, doc.folder_id || "");
  if (target !== null && target !== (doc.folder_id || "")) updateDocument(doc, { folder_id: target || null }, "Moved");
}

async function deleteDocument(doc) {
  if (!(await confirmAction("Delete document?", `“${doc.name}” and its indexed passages will be removed from the knowledge base. This can't be undone.`))) return;
  try {
    await api("DELETE", `/api/documents/${doc.id}`);
    if (state.viewer?.doc?.id === doc.id) closeViewer();
    toast("Document deleted");
    refresh();
  } catch (error) { toast(error.message, true); }
}

async function createFolder(parentId = state.selectedFolder) {
  const name = await promptName(parentId ? `New folder in ${folderById(parentId)?.name}` : "New folder", "", "Create");
  if (!name) return;
  try {
    const folder = await api("POST", "/api/folders", { name, parent_id: parentId || null });
    if (parentId) state.expanded.add(parentId);
    saveExpanded();
    state.selectedFolder = folder.id;
    await refresh();
  } catch (error) { toast(error.message, true); }
}

async function renameFolder(folder) {
  const name = await promptName("Rename folder", folder.name, "Rename");
  if (!name || name === folder.name) return;
  try { await api("PATCH", `/api/folders/${folder.id}`, { name }); refresh(); } catch (error) { toast(error.message, true); }
}

async function moveFolder(folder) {
  const exclude = new Set([folder.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of state.folders) if (f.parent_id && exclude.has(f.parent_id) && !exclude.has(f.id)) { exclude.add(f.id); grew = true; }
  }
  const target = await pickFolder(`Move folder “${folder.name}”`, folder.parent_id || "", exclude);
  if (target === null || target === (folder.parent_id || "")) return;
  try { await api("PATCH", `/api/folders/${folder.id}`, { parent_id: target || null }); toast("Folder moved"); refresh(); } catch (error) { toast(error.message, true); }
}

async function deleteFolder(folder) {
  const ok = await confirmAction("Delete folder?", `“${folder.name}” will be removed. Its documents and subfolders move up one level; nothing is deleted.`, "Delete folder");
  if (!ok) return;
  try { await api("DELETE", `/api/folders/${folder.id}`); toast("Folder deleted"); refresh(); } catch (error) { toast(error.message, true); }
}

// ---------------------------------------------------------------- chat
function renderScope() {
  const scope = $("scope");
  if (!state.scope) { fill(scope, ); return; }
  fill(scope, h("span", { class: "pill" }, svg("folder"), "Searching in ", h("b", {}, folderPath(state.scope).join(" / ")),
    h("button", { type: "button", "aria-label": "Search all documents", title: "Search all documents", onclick: () => { state.scope = null; renderScope(); } }, svg("x"))));
}

function sourceChip(source, onClick) {
  return h("button", {
    class: "source", type: "button", title: source.quote ? `“${source.quote}”` : source.doc_name,
    dataset: { n: source.n },
    onclick: onClick,
  }, h("span", { class: "n" }, source.n), fileIcon(source.ext, true),
    h("span", { class: "src-name" }, source.doc_name), h("span", { class: "src-loc" }, `· ${source.location}`));
}

function answerBody(message) {
  const bubble = h("div", { class: "bubble" });
  const byN = new Map(message.sources.map((s) => [s.n, s]));
  for (const paragraph of message.answer.split(/\n{2,}/)) {
    const p = h("p", { class: message.mode === "grounded" ? "" : "muted" });
    const pattern = /\[(\d+)\]/g;
    let last = 0;
    for (const match of paragraph.matchAll(pattern)) {
      p.append(paragraph.slice(last, match.index));
      const source = byN.get(Number(match[1]));
      if (source) {
        p.append(h("button", { class: "cite", type: "button", title: `${source.doc_name} · ${source.location}`, "aria-label": `Source ${source.n}: ${source.doc_name}, ${source.location}`, onclick: () => openSource(source) }, source.n));
      }
      last = match.index + match[0].length;
    }
    p.append(paragraph.slice(last));
    bubble.append(p);
  }
  return bubble;
}

function renderMessages() {
  const list = $("messages");
  if (!state.messages.length) {
    const ready = state.stats.indexed_documents > 0;
    fill(list, h("div", { class: "welcome" },
      h("h1", {}, "Ask your documents"),
      h("p", {}, ready
        ? "JARVIS answers from your uploaded files and shows the exact document, page or slide behind every answer."
        : "Upload PDFs, Word documents, presentations or text files. JARVIS will index them and answer with exact page and slide citations."),
      ready ? h("div", { class: "suggestions" },
        ...["Summarize the key points of my documents", "What deadlines are mentioned?", "What does the presentation say about the architecture?"]
          .map((q) => h("button", { type: "button", onclick: () => ask(q) }, q))) : null));
    return;
  }
  fill(list, ...state.messages.map((message) => {
    if (message.role === "user") return h("div", { class: "msg user" }, h("div", { class: "bubble" }, message.content));
    if (message.pending) return h("div", { class: "msg assistant" }, h("div", { class: "typing", "aria-label": "JARVIS is thinking" }, h("span"), h("span"), h("span")));
    const parts = [answerBody(message)];
    if (message.mode === "grounded" && message.sources.length) {
      parts.push(h("div", { class: "sources", "aria-label": "Sources" }, h("span", { class: "sources-label" }, "Sources"),
        ...message.sources.map((s) => sourceChip(s, () => openSource(s)))));
    } else if (message.mode === "extractive" && message.sources.length) {
      parts.push(h("div", { class: "passages" }, ...message.sources.map((s) => h("button", { class: "passage", type: "button", onclick: () => openSource(s) },
        sourceChip(s), h("div", {}, s.quote)))));
    }
    return h("div", { class: "msg assistant" }, ...parts);
  }));
  list.scrollTop = list.scrollHeight;
}

async function ask(question) {
  question = question.trim();
  if (!question || state.asking) return;
  const history = state.messages.filter((m) => !m.pending && !m.error).slice(-6).map((m) => ({ role: m.role, content: m.role === "user" ? m.content : m.answer }));
  state.messages.push({ role: "user", content: question });
  const pending = { role: "assistant", pending: true };
  state.messages.push(pending);
  state.asking = true;
  $("send").disabled = true;
  $("question").value = "";
  autosize();
  renderMessages();
  try {
    const result = await api("POST", "/api/ask", { question, history, folder_id: state.scope });
    Object.assign(pending, { pending: false, answer: result.answer, sources: result.sources, mode: result.mode });
  } catch (error) {
    Object.assign(pending, { pending: false, error: true, answer: `Something went wrong: ${error.message}`, sources: [], mode: "error" });
  }
  state.asking = false;
  $("send").disabled = false;
  renderMessages();
  $("question").focus();
}

function autosize() {
  const area = $("question");
  area.style.height = "auto";
  area.style.height = `${Math.min(area.scrollHeight, 160)}px`;
}

// ---------------------------------------------------------------- viewer
const contentCache = new Map();
async function loadContent(docId) {
  const doc = docById(docId);
  const key = `${docId}:${doc?.updated_at}`;
  if (!contentCache.has(key)) contentCache.set(key, api("GET", `/api/documents/${docId}/content`));
  try { return await contentCache.get(key); } catch (error) { contentCache.delete(key); throw error; }
}

function openSource(source) {
  openDocument(source.doc_id, source);
}

async function openDocument(docId, source = null) {
  const doc = docById(docId);
  if (doc && doc.status !== "completed") {
    toast(doc.status === "failed" ? doc.error || "This document failed to process." : "This document is still being processed.");
    return;
  }
  $("explorer").classList.remove("open");
  let data;
  try { data = await loadContent(docId); } catch (error) { toast(error.message, true); return; }
  state.viewer = { doc: data.document, segments: data.segments, source, tab: "text" };
  document.querySelectorAll(".source.active").forEach((el) => el.classList.remove("active"));
  renderViewer();
  renderTree();
}

function closeViewer() {
  state.viewer = null;
  $("viewer").hidden = true;
  renderTree();
}

function originalUrl(doc, source) {
  const base = `/api/documents/${doc.id}/file`;
  if (doc.ext === ".pdf" && source?.unit === "page") return `${base}#page=${source.number}`;
  return base;
}

function renderViewer() {
  const { doc, segments, source, tab } = state.viewer;
  const viewer = $("viewer");
  viewer.hidden = false;
  fill($("viewer-title"), fileIcon(doc.ext), h("div", { style: "min-width:0" },
    h("div", { class: "t-name", title: doc.name }, doc.name),
    h("div", { class: "t-meta" }, source ? `Cited: ${source.location}` : `${doc.segment_count} ${unitName(doc.unit, doc.segment_count)} · ${formatSize(doc.size)}`)));
  const canEmbed = doc.ext === ".pdf" || doc.ext === ".txt";
  const tabs = [h("button", { class: `tab${tab === "text" ? " on" : ""}`, onclick: () => { state.viewer.tab = "text"; renderViewer(); } }, source ? "Cited passage" : "Text")];
  if (canEmbed) tabs.push(h("button", { class: `tab${tab === "original" ? " on" : ""}`, onclick: () => { state.viewer.tab = "original"; renderViewer(); } }, "Original"));
  tabs.push(h("a", {
    href: canEmbed ? originalUrl(doc, source) : `/api/documents/${doc.id}/file?download=1`,
    target: canEmbed ? "_blank" : null, rel: "noopener",
  }, svg(canEmbed ? "open" : "download"), canEmbed ? (source?.unit === "page" ? `Open at page ${source.number}` : "Open original") : `Download ${doc.ext.slice(1).toUpperCase()}`));
  fill($("viewer-tabs"), ...tabs);

  const body = $("viewer-body");
  if (tab === "original") {
    fill(body, h("iframe", { src: originalUrl(doc, source), title: doc.name }));
    return;
  }
  const nodes = [];
  if (source && !source.quote_verified) {
    nodes.push(h("div", { class: "viewer-note" }, "Highlighted: the retrieved passage used for this answer."));
  }
  let target = null;
  for (const segment of segments) {
    const isTarget = source && segment.idx === source.segment_idx;
    const text = h("div", { class: "seg-text" });
    if (isTarget) {
      const start = Math.max(0, Math.min(source.highlight_start, segment.text.length));
      const end = Math.max(start, Math.min(source.highlight_end, segment.text.length));
      text.append(segment.text.slice(0, start), h("mark", {}, segment.text.slice(start, end)), segment.text.slice(end));
    } else {
      text.append(segment.text);
    }
    const card = h("section", { class: `seg${isTarget ? " target" : ""}` },
      h("div", { class: "seg-head" }, h("b", {}, segment.location), segment.unit !== "section" && segment.label ? h("span", {}, segment.label) : null),
      text);
    if (isTarget) target = card;
    nodes.push(card);
  }
  fill(body, ...nodes);
  requestAnimationFrame(() => {
    const mark = target?.querySelector("mark");
    (mark || target)?.scrollIntoView({ block: "center" });
    if (!target) body.scrollTop = 0;
  });
}

function unitName(unit, count) {
  const names = { page: "page", slide: "slide", section: "section", lines: "block" };
  const name = names[unit] || "part";
  return count === 1 ? name : `${name}s`;
}

// ---------------------------------------------------------------- boot
function bind() {
  bindDropzone();
  $("new-folder").addEventListener("click", () => createFolder());
  $("search").addEventListener("input", (event) => { state.search = event.target.value; renderTree(); });
  $("composer").addEventListener("submit", (event) => { event.preventDefault(); ask($("question").value); });
  $("question").addEventListener("input", autosize);
  $("question").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); ask($("question").value); }
  });
  $("viewer-close").addEventListener("click", closeViewer);
  $("toggle-explorer").addEventListener("click", (event) => { event.stopPropagation(); $("explorer").classList.toggle("open"); });
}

bind();
renderMessages();
refresh().then(renderMessages);
