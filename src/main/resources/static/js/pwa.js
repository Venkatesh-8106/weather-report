export function initPwa({ doc = globalThis.document, win = globalThis.window, nav = globalThis.navigator } = {}) {
    const button = doc.getElementById("install-app");
    const status = doc.getElementById("install-app-status");
    const standalone = win.matchMedia?.("(display-mode: standalone)");
    let promptEvent = null;
    let installed = false;

    function update() {
        button.hidden = installed || Boolean(standalone?.matches || nav?.standalone);
        if (button.hidden) status.hidden = true;
    }

    function message(text) {
        status.textContent = text;
        status.hidden = false;
    }

    update();
    win.addEventListener("beforeinstallprompt", event => {
        event.preventDefault();
        promptEvent = event;
        button.disabled = false;
        update();
    });
    win.addEventListener("appinstalled", () => {
        installed = true;
        promptEvent = null;
        update();
    });
    standalone?.addEventListener?.("change", update);

    button.addEventListener("click", async () => {
        if (button.hidden || button.disabled) return;
        if (!promptEvent) {
            message("Open SkyCast in Chrome or Edge and use the Install app option in the browser menu. On Android, choose Add to home screen or Install app. On iPhone, use Safari's Share menu and Add to Home Screen.");
            return;
        }
        const event = promptEvent;
        promptEvent = null;
        button.disabled = true;
        try {
            await event.prompt();
            const choice = await event.userChoice;
            if (choice?.outcome === "accepted") {
                installed = true;
                update();
            } else message("Installation dismissed. You can install SkyCast later from your browser menu.");
        } catch {
            message("Installation could not start. Try the Install app option in your browser menu.");
        } finally { button.disabled = false; }
    });

    // Reuse the notification worker; do not prompt for notification or location permissions.
    if (win.isSecureContext && nav?.serviceWorker) {
        nav.serviceWorker.register("/alert-notifications-sw.js").catch(() => {
            // Installation remains available even if offline support could not be prepared.
        });
    }
}

if (typeof document !== "undefined" && typeof window !== "undefined") initPwa();
