(function () {
  const BACKGROUND = "#0e0e0e";
  const FOREGROUND = "#f5f5f5";
  const INITIAL_FONT_SIZE = 13;
  const SCROLLBACK_LINES = 5000;
  const host = document.getElementById("terminal");
  const terminal = new Terminal({
    fontFamily: 'Menlo, "DejaVu Sans Mono", "Roboto Mono", monospace',
    fontSize: INITIAL_FONT_SIZE,
    cursorBlink: true,
    scrollback: SCROLLBACK_LINES,
    theme: { background: BACKGROUND, foreground: FOREGROUND, cursor: FOREGROUND },
  });
  const fit = new FitAddon.FitAddon();
  let reportedSize = "";
  let isApplicationCursor = false;

  function post(message) {
    window.ReactNativeWebView.postMessage(JSON.stringify(message));
  }

  function fittedSize() {
    fit.fit();
    return { cols: terminal.cols, rows: terminal.rows };
  }

  function refit() {
    const size = fittedSize();
    const key = size.cols + "x" + size.rows;
    if (key === reportedSize) return;
    reportedSize = key;
    post({ type: "resize", cols: size.cols, rows: size.rows });
  }

  function reportCursorMode() {
    const mode = terminal.modes.applicationCursorKeysMode;
    if (mode === isApplicationCursor) return;
    isApplicationCursor = mode;
    post({ type: "cursorMode", isApplication: mode });
  }

  function visibleText() {
    const buffer = terminal.buffer.active;
    const lines = [];
    for (let row = 0; row < terminal.rows; row += 1) {
      const line = buffer.getLine(buffer.viewportY + row);
      lines.push(line ? line.translateToString(true) : "");
    }
    return lines.join("\n").trimEnd();
  }

  terminal.loadAddon(fit);
  terminal.open(host);
  terminal.onData((data) => post({ type: "input", data }));
  new ResizeObserver(refit).observe(host);

  window.exarchTerminal = {
    write(data) {
      terminal.write(data, reportCursorMode);
    },
    reset(data) {
      terminal.reset();
      terminal.write(data, reportCursorMode);
    },
    setFontSize(size) {
      terminal.options.fontSize = size;
      refit();
    },
    paste(text) {
      terminal.paste(text);
    },
    copy() {
      post({ type: "copy", text: terminal.getSelection() || visibleText() });
    },
    focus() {
      terminal.focus();
    },
  };

  const size = fittedSize();
  reportedSize = size.cols + "x" + size.rows;
  post({ type: "ready", cols: size.cols, rows: size.rows });
})();
