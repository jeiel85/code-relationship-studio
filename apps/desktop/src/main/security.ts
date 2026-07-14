import type { BrowserWindow, Session } from 'electron';

/**
 * 09_security_privacy_and_licensing.md §1 local-only security defaults: strict CSP, no
 * remote font/script loading, navigation and new-window creation blocked entirely (this
 * app never needs to open an external URL inside its own window).
 */
export function applySessionSecurityDefaults(session: Session): void {
  session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        ],
      },
    });
  });

  session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
}

export function applyWindowSecurityDefaults(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // `will-navigate` only fires for post-load navigation (link clicks, location.href=, etc.),
  // never for the initial loadURL/loadFile call — this app has no legitimate reason to
  // navigate anywhere afterward, so every such attempt is blocked outright. Comparing
  // URL origins here would be unsafe: `file://` URLs all report origin "null", so an
  // origin check would silently allow navigation to an arbitrary local file in production.
  window.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  window.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
}
