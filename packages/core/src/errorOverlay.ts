import type { StageHandle } from "./stage.js";

export interface ErrorOverlayOptions {
  stage: StageHandle;
  onReload?: () => void;
}

export interface ErrorOverlayHandle {
  element: HTMLDivElement;
  show: (error: unknown, reset?: () => void) => void;
  clear: () => void;
  isVisible: () => boolean;
  getLastError: () => Error | null;
  destroy: () => void;
}

export function normalizeOverlayError(error: unknown): Error {
  if (error instanceof Error) {
    return error;
  }
  if (typeof error === "string") {
    return new Error(error);
  }
  if (error && typeof error === "object" && "message" in error) {
    const err = new Error(String((error as { message: unknown }).message));
    if ("name" in error && typeof (error as { name: unknown }).name === "string") {
      err.name = (error as { name: string }).name;
    }
    if ("stack" in error && typeof (error as { stack: unknown }).stack === "string") {
      err.stack = (error as { stack: string }).stack;
    }
    return err;
  }
  return new Error(String(error));
}

export function createErrorOverlay(options: ErrorOverlayOptions): ErrorOverlayHandle {
  const { stage } = options;
  const doc = stage.wrapper.ownerDocument;
  const win = doc.defaultView;

  let visible = false;
  let destroyed = false;
  let lastError: Error | null = null;
  let activeReset: (() => void) | null = null;

  const backdrop = doc.createElement("div");
  backdrop.dataset.rsgErrorOverlay = "";
  backdrop.dataset.rsgErrorVisible = "false";
  backdrop.setAttribute("role", "alertdialog");
  backdrop.setAttribute("aria-modal", "true");
  Object.assign(backdrop.style, {
    position: "absolute",
    inset: "0",
    display: "none",
    alignItems: "center",
    justifyContent: "center",
    padding: "24px",
    backgroundColor: "rgba(9, 13, 22, 0.9)",
    zIndex: "9998",
    boxSizing: "border-box",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    color: "#f8fafc",
  });

  const card = doc.createElement("div");
  Object.assign(card.style, {
    width: "100%",
    maxWidth: "820px",
    maxHeight: "calc(100% - 32px)",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    padding: "20px 24px",
    borderRadius: "12px",
    backgroundColor: "#111827",
    border: "1px solid rgba(248, 113, 113, 0.55)",
    boxShadow: "0 24px 64px rgba(0, 0, 0, 0.7)",
    boxSizing: "border-box",
    overflow: "hidden",
  });

  const headerRow = doc.createElement("div");
  Object.assign(headerRow.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
  });

  const badge = doc.createElement("span");
  badge.textContent = "RSG Runtime Error";
  Object.assign(badge.style, {
    fontSize: "11px",
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    padding: "3px 8px",
    borderRadius: "9999px",
    backgroundColor: "rgba(239, 68, 68, 0.22)",
    border: "1px solid rgba(248, 113, 113, 0.5)",
    color: "#fca5a5",
  });

  const nameEl = doc.createElement("span");
  nameEl.dataset.rsgErrorName = "";
  Object.assign(nameEl.style, {
    fontSize: "14px",
    fontWeight: "700",
    color: "#f87171",
    flex: "1 1 auto",
  });

  headerRow.appendChild(badge);
  headerRow.appendChild(nameEl);

  const messageEl = doc.createElement("div");
  messageEl.dataset.rsgErrorMessage = "";
  Object.assign(messageEl.style, {
    fontSize: "15px",
    fontWeight: "600",
    lineHeight: "1.45",
    color: "#f8fafc",
    wordBreak: "break-word",
  });

  const stackEl = doc.createElement("pre");
  stackEl.dataset.rsgErrorStack = "";
  Object.assign(stackEl.style, {
    margin: "0",
    padding: "12px",
    borderRadius: "8px",
    backgroundColor: "#020617",
    border: "1px solid rgba(148, 163, 184, 0.22)",
    color: "#cbd5e1",
    fontSize: "12px",
    lineHeight: "1.45",
    overflow: "auto",
    maxHeight: "300px",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  });

  const actionsRow = doc.createElement("div");
  Object.assign(actionsRow.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: "8px",
    paddingTop: "4px",
  });

  const retryBtn = doc.createElement("button");
  retryBtn.type = "button";
  retryBtn.textContent = "Retry";
  retryBtn.dataset.rsgErrorRetry = "";
  Object.assign(retryBtn.style, {
    padding: "7px 14px",
    borderRadius: "6px",
    border: "1px solid #38bdf8",
    backgroundColor: "rgba(14, 165, 233, 0.22)",
    color: "#f8fafc",
    fontSize: "12px",
    fontWeight: "600",
    cursor: "pointer",
  });

  const reloadBtn = doc.createElement("button");
  reloadBtn.type = "button";
  reloadBtn.textContent = "Reload";
  reloadBtn.dataset.rsgErrorReload = "";
  Object.assign(reloadBtn.style, {
    padding: "7px 14px",
    borderRadius: "6px",
    border: "1px solid rgba(148, 163, 184, 0.35)",
    backgroundColor: "rgba(30, 41, 59, 0.9)",
    color: "#e2e8f0",
    fontSize: "12px",
    fontWeight: "600",
    cursor: "pointer",
  });

  const clear = () => {
    if (destroyed) {
      return;
    }
    visible = false;
    lastError = null;
    activeReset = null;
    backdrop.dataset.rsgErrorVisible = "false";
    backdrop.style.display = "none";
  };

  retryBtn.addEventListener("click", () => {
    const resetFn = activeReset;
    clear();
    if (resetFn) {
      resetFn();
    }
  });

  reloadBtn.addEventListener("click", () => {
    if (options.onReload) {
      options.onReload();
      return;
    }
    win?.location?.reload?.();
  });

  actionsRow.appendChild(retryBtn);
  actionsRow.appendChild(reloadBtn);

  card.appendChild(headerRow);
  card.appendChild(messageEl);
  card.appendChild(stackEl);
  card.appendChild(actionsRow);
  backdrop.appendChild(card);
  stage.wrapper.appendChild(backdrop);

  const show = (rawError: unknown, reset?: () => void) => {
    if (destroyed) {
      return;
    }
    const err = normalizeOverlayError(rawError);
    lastError = err;
    activeReset = reset ?? null;
    visible = true;

    nameEl.textContent = err.name || "Error";
    messageEl.textContent = err.message || "An unexpected error occurred.";
    const stackText = err.stack?.trim() || `${err.name}: ${err.message}`;
    stackEl.textContent = stackText;
    retryBtn.textContent = reset ? "Retry" : "Dismiss";

    backdrop.dataset.rsgErrorVisible = "true";
    backdrop.style.display = "flex";
  };

  return {
    element: backdrop,
    show,
    clear,
    isVisible: () => visible,
    getLastError: () => lastError,
    destroy: () => {
      if (destroyed) {
        return;
      }
      destroyed = true;
      visible = false;
      lastError = null;
      activeReset = null;
      backdrop.remove();
    },
  };
}
