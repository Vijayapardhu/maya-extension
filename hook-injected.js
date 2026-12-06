(() => {
  if (window.__mayaAFHook) return;
  window.__mayaAFHook = true;
  const TARGETS = ["get-grand-assessment-questions-by-id", "get-random-deep-dive-question"];
  const isTarget = (url) => !!url && TARGETS.some((t) => String(url).includes(t));
const post = (data) => {
    try {
      window.postMessage({ source: "maya-af-hook", type: "questions", data: data }, "*");
    } catch (e) {}
  };
const postMeta = (meta) => {
    try {
      window.postMessage({ source: "maya-af-hook", type: "meta", data: meta }, "*");
    } catch (e) {}
  };
  const storeQuestions = (data) => {
    try {
      const raw = JSON.stringify(data);
      document.documentElement.setAttribute("data-maya-af-questions", raw);
    } catch (e) {}
  };
  const storeMeta = (meta) => {
    try {
      if (meta) {
        document.documentElement.setAttribute("data-maya-af-meta", JSON.stringify(meta));
      }
    } catch (e) {}
  };
  const extractMeta = (body) => {
    try {
      if (typeof body === "string") body = JSON.parse(body);
      if (body instanceof URLSearchParams) {
        const id = body.get("id");
        const roll_no = body.get("roll_no");
        if (id && roll_no) return { id: id, roll_no: roll_no };
        return null;
      }
      if (body && body.id && body.roll_no) return { id: body.id, roll_no: body.roll_no };
    } catch (e) {}
    return null;
  };
  const origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (...args) {
      const url = (typeof args[0] === "string" ? args[0] : (args[0] && args[0].url)) || "";
      const p = origFetch.apply(this, args);
      if (isTarget(url)) {
        const meta = extractMeta(args[1] && args[1].body);
        if (meta) postMeta(meta);
        p.then((resp) => {
          try {
            resp.clone().json().then((data) => {
              post(data);
              storeQuestions(data);
            }).catch(() => {});
          } catch (e) {}
        }).catch(() => {});
      }
      return p;
    };
  }
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__mayaAFUrl = url;
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    const meta = extractMeta(args[0]);
    if (meta) postMeta(meta);
    this.addEventListener("load", function () {
      try {
        if (isTarget(this.__mayaAFUrl) && this.responseText) {
          const data = JSON.parse(this.responseText);
          post(data);
          storeQuestions(data);
        }
      } catch (e) {}
    });
    return origSend.apply(this, args);
  };

  /* ---------------- main-world simulated typing ---------------- */
  // Content scripts run in an isolated world and cannot reach editor
  // instances (Monaco / CodeMirror) created by the page. The injected
  // listener runs in the page's main world, so it can use the editor's
  // own API to insert text *as if typed* (no paste event, which shells
  // often block/track). Falls back to per-character DOM events.
  const sleep = (d) => new Promise((r) => setTimeout(r, d));

  function domTypeChar(target, ch) {
    if (!target) return;
    try { target.focus(); } catch (e) {}
    try {
      // insertText produces a real 'beforeinput' + 'input' with inputType
      // 'insertText' and NO 'paste' event, which is what editors listen to.
      const ok = document.execCommand("insertText", false, ch);
      if (!ok) throw new Error("execCommand false");
    } catch (e) {
      try {
        target.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: ch }));
        if (target.isContentEditable) {
          const sel = window.getSelection();
          if (sel && sel.rangeCount) {
            const range = sel.getRangeAt(0);
            range.deleteContents();
            range.insertNode(document.createTextNode(ch));
            range.collapse(false);
            sel.removeAllRanges(); sel.addRange(range);
          }
        } else if (typeof target.value === "string") {
          const start = target.selectionStart || 0; const end = target.selectionEnd || 0;
          target.value = target.value.slice(0, start) + ch + target.value.slice(end);
          target.selectionStart = target.selectionEnd = start + ch.length;
        }
        target.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: true, inputType: "insertText", data: ch }));
      } catch (e2) {}
    }
    // NOTE: we deliberately do NOT dispatch a synthetic printable `keydown`.
    // This page's own Monaco onKeyDown re-inserts printable keys on
    // `keydown` (and `z()` checks `!defaultPrevented`); combining that with
    // execCommand/trigger would insert each char twice. `beforeinput`+`input`
    // (and Monaco `trigger('keyboard','type')`) are sufficient, and never
    // fire a `paste` event. Per-char keeps `beforeinput.data` length 1, under
    // any "typing-burst" heuristic.
  }

  
  // Normalize code for insertion WITHOUT changing semantics:
  // CRLF/CR -> LF, tabs in indentation -> 4 spaces, strip trailing ws,
  // trim leading blank lines, single trailing newline. Indentation
  // structure itself is preserved (we never re-indent Python ourselves).
  function normalizeCodeForEditor(text) {
    let v = String(text || "");
    v = v.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    v = v.split("\n").map(function (line) {
      // convert leading tabs (indentation) to 4 spaces, strip trailing ws
      var m = line.match(/^[ \t]*/);
      var lead = m ? m[0] : "";
      var rest = line.slice(lead.length);
      var spaces = "";
      for (var i = 0; i < lead.length; i++) {
        if (lead[i] === "\t") spaces += "    "; else spaces += lead[i];
      }
      // collapse any leading spaces count that's a pure multiple stays as-is;
      // do NOT add/remove indentation levels (Python semantics!).
      return (spaces + rest).replace(/[ \t]+$/g, "");
    }).join("\n");
    v = v.replace(/^\n+/, "").replace(/\n+$/, "\n");
    return v;
  }

  async function typeIntoEditor(text, speedMs, targetSel) {
    const full = normalizeCodeForEditor(text);
    // 1) Monaco (VS Code-style editors)
    const monaco = window.monaco;
    if (monaco && monaco.editor) {
      const editors = monaco.editor.getEditors ? monaco.editor.getEditors() : [];
      let ed = editors && editors.length ? editors[0] : null;
      if (!ed) {
        const models = monaco.editor.getModels ? monaco.editor.getModels() : [];
        if (models && models.length && monaco.editor.getEditors) {
          ed = monaco.editor.getEditors()[0];
        }
      }
      if (ed && ed.trigger) {
        try { ed.focus(); } catch (e) {}
        // CRITICAL: stop Monaco re-indenting each new line on top of the
        // indentation we type. Otherwise every line accumulates spaces to
        // the right. 4-space Python indentation, no auto-format.
        var prevOpts = null;
        try { prevOpts = ed.getRawOptions ? ed.getRawOptions() : null; } catch (e) {}
        try {
          ed.updateOptions({
            autoIndent: "none",
            tabSize: 4,
            insertSpaces: true,
            detectIndentation: false,
            formatOnType: false,
            formatOnPaste: false,
            trimAutoWhitespace: false,
            wordWrap: "on",
            automaticLayout: true
          });
        } catch (e) {}
        try { ed.setValue(""); } catch (e) {}
        try { ed.setPosition({ lineNumber: 1, column: 1 }); } catch (e) {}
        // type char-by-char via Monaco's own 'type' command (no paste event).
        // We type the exact 4-space indentation ourselves; autoIndent=none
        // prevents doubling it. Unicode-safe (for..of over code points).
        // Emit live per-character progress for the Maya panel indicator.
        const totalChars = [...full].length;
        let doneChars = 0;
        for (const ch of full) {
          ed.trigger("keyboard", "type", { text: ch });
          doneChars++;
          try { window.postMessage({ source: "maya-af-hook", type: "typing-progress", done: doneChars, total: totalChars }, "*"); } catch (e) {}
          if (speedMs) await sleep(speedMs);
        }
        // restore page's original auto-indent preference
        try {
          if (prevOpts && ed.updateOptions) {
            ed.updateOptions({
              autoIndent: prevOpts.autoIndent != null ? prevOpts.autoIndent : "full",
              formatOnType: !!prevOpts.formatOnType,
              formatOnPaste: !!prevOpts.formatOnPaste
            });
          }
        } catch (e) {}
        return true;
      }
    }
    // 2) CodeMirror 6
    const cm6 = document.querySelector(".cm-editor");
    if (cm6 && cm6.cmView && cm6.cmView.view) {
      const view = cm6.cmView.view;
      try {
        view.focus();
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "" } });
        for (const ch of full) { view.dispatch(view.state.replaceSelection(ch));
          if (speedMs) await sleep(speedMs);
        }
        return true;
      } catch (e) {}
    }
    // 3) CodeMirror 5
    const cm5 = document.querySelector(".CodeMirror");
    if (cm5 && cm5.CodeMirror) {
      try {
        const cm = cm5.CodeMirror;
        cm.focus(); cm.setValue("");
        for (const ch of full) { cm.replaceSelection(ch); if (speedMs) await sleep(speedMs); }
        return true;
      } catch (e) {}
    }
    // 4) Fallback: hidden editor textarea / contenteditable / any target
    let target = null;
    if (targetSel) { try { target = document.querySelector(targetSel); } catch (e) {} }
    if (!target) {
      target = document.querySelector(".monaco-editor textarea.inputarea") ||
               document.querySelector(".cm-content") ||
               document.querySelector(".CodeMirror textarea") ||
               document.activeElement;
    }
    if (!target) return false;
    try { target.focus(); } catch (e) {}
    // clear existing
    try {
      if (document.execCommand) document.execCommand("selectAll", false, null);
      document.execCommand("delete", false, null);
    } catch (e) {}
    for (const ch of full) { domTypeChar(target, ch); if (speedMs) await sleep(speedMs); }
    return true;
  }

  window.addEventListener("maya-af-type", (ev) => {
    const d = (ev && ev.detail) || {};
    typeIntoEditor(d.text, typeof d.speed === "number" ? d.speed : 12, d.target || null)
      .then((ok) => { try { window.postMessage({ source: "maya-af-hook", type: "typed", ok: !!ok }, "*"); } catch (e) {} })
      .catch(() => { try { window.postMessage({ source: "maya-af-hook", type: "typed", ok: false }, "*"); } catch (e) {} });
  });

  document.documentElement.setAttribute("data-maya-af-hook-installed", "1");
})();
