# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright"]
# ///
"""
tools/e2e_correcciones.py
Prueba E2E de la pantalla Correcciones con la app REAL en Edge (oct-2026).

Cubre lo que cambió en el flujo de corrección:
  1. Enter guarda la tarjeta y el foco pasa solo a la siguiente.
  2. "Cambios guardados" muestra el antes (vacío) y el después.
  3. Deshacer regresa el valor, la incidencia y el contador.
  4. Licencia no se puede deshacer, porque se copia al catálogo.

Sin Supabase: siembra una sesión en localStorage para saltar el login,
inyecta filas en State y deja que el SVE real calcule las incidencias,
igual que tras un cruce de fuentes.

Uso (desde la raíz del repo, usa el Edge instalado y no descarga navegadores):
  uv run --index-url https://pypi.ci.artifacts.walmart.com/artifactory/api/pypi/external-pypi/simple \
         --allow-insecure-host pypi.ci.artifacts.walmart.com tools/e2e_correcciones.py [captura.png]
"""
import functools
import http.server
import sys
import threading
from pathlib import Path

from playwright.sync_api import Error as PlaywrightError, expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent


class QuietServer(http.server.ThreadingHTTPServer):
    # La app pide decenas de módulos ES a la vez; con la cola de 5 por defecto, Windows rechaza conexiones.
    request_queue_size = 128
    daemon_threads = True

    def handle_error(self, request, client_address):
        # Edge corta conexiones keep-alive ociosas; no es un fallo de la prueba.
        if not isinstance(sys.exc_info()[1], ConnectionError):
            super().handle_error(request, client_address)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def start_server() -> str:
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    server = QuietServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{server.server_address[1]}"


SEED_SESSION = """
  localStorage.setItem('sd_known_user', JSON.stringify({ id: 'e2e', username: 'e2e', displayName: 'Prueba E2E', captureName: 'E2E' }));
  localStorage.setItem('sd_session', JSON.stringify({ userId: 'e2e', lastActivityAt: Date.now() }));
"""

# Tres rutas sin operador (CRÍTICA) y una sin licencia (ADVERTENCIA). El SVE real decide las tarjetas.
LOAD_DAY = """async () => {
  const { State } = await import('/src/core/state.js');
  const { UI } = await import('/src/ui/ui.js');
  const { runSVE } = await import('/src/features/validation/sve.js');
  // _matched: la fila ya se cruzó con su PDF; sin esto el SVE solo reporta no_pdf.
  const row = (id, ruta, dette, op, lic) => ({ _rowId: id, _matched: true, RUTA: ruta, DETTE: dette, OPERADOR: op, _LIC: lic, 'LIC.': lic, TARIMAS: '12', 'MARCHAMO 1': '48' + id.slice(-4) });
  State.merged = [
    row('r-1128', '1128', '1951', '', 'A1'), row('r-1206', '1206', '3711', '', 'B2'),
    row('r-1104', '1104', '6659', '', 'C3'), row('r-1108', '1108', '6578', 'ANA LOPEZ', ''),
  ];
  State.edits.length = 0;
  const sve = runSVE(State.merged, State.merged.length, 0);
  State.sveIssues = sve.issues;
  UI.renderSVE(sve.issues, sve.quality, sve.nCrit, sve.nWarn, sve.nInfo, sve.nPass);
  UI.resetFixPeak();
  UI.renderFixList();
  document.querySelector('.step[data-goto="fix"]')?.click();
}"""

READ_ROW = "async id => (await import('/src/core/state.js')).State.merged.find(r => r._rowId === id)"


def open_app(page, url: str, attempts: int = 3) -> None:
    """La red de esta máquina a veces tira ERR_SOCKET_NOT_CONNECTED incluso en localhost: se reintenta."""
    for attempt in range(1, attempts + 1):
        try:
            page.goto(url)
            return
        except PlaywrightError as err:
            if attempt == attempts:
                raise
            print(f"reintento {attempt}: {err.message.splitlines()[0]}")


def main(screenshot: str | None) -> None:
    base = start_server()
    errors: list[str] = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", args=["--no-proxy-server"])
        page = browser.new_page(viewport={"width": 1366, "height": 900})
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.add_init_script(SEED_SESSION)
        page.route("https://fonts.*/**", lambda route: route.abort())  # sin internet en la prueba
        # ?pwa-dev=1: bypass oficial del gate de instalación (core/pwa-install.js); sin él init() no corre.
        open_app(page, f"{base}/index.html?pwa-dev=1")
        # Sin modal de modo (oct-2026): la app arranca en sin macro sin preguntar.
        page.locator("#btnUseMacro").wait_for(state="visible")
        page.evaluate(LOAD_DAY)

        counter = page.locator("#fixCounter")
        pending = int(counter.inner_text())
        first_input = page.locator("#fixList .fix-card .fix-input").first
        assert pending >= 3, f"se esperaban >= 3 pendientes, hay {pending}"
        print(f"pendientes al cargar: {pending}")

        # 1. Enter guarda y el foco brinca a la siguiente tarjeta.
        first_input.fill("JUAN PEREZ")
        first_input.press("Enter")
        expect(counter).to_have_text(str(pending - 1))
        focused = page.evaluate("() => document.activeElement.matches('#fixList .fix-input')")
        assert focused, "tras Enter el foco no quedó en la siguiente tarjeta"
        page.keyboard.type("MARIA GOMEZ")
        page.keyboard.press("Enter")
        expect(counter).to_have_text(str(pending - 2))
        print("Enter: guarda y enfoca la siguiente (2 seguidas sin mouse)")

        # 2. Antes y después.
        section = page.locator("#fixChangesSection")
        expect(section).to_be_visible()
        expect(page.locator("#fixChangesCount")).to_have_text("2 cambios guardados")
        section.locator("summary").click()
        newest = page.locator("#fixChangesList .fix-change").first
        expect(newest.locator("ins")).to_have_text("MARIA GOMEZ")
        expect(newest.locator("del")).to_have_text("vacío")
        print("Cambios guardados: antes 'vacío' -> después 'MARIA GOMEZ'")
        if screenshot:
            page.screenshot(path=screenshot, full_page=True)

        # 3. Deshacer el más reciente.
        newest.locator(".fix-undo-btn").click()
        expect(counter).to_have_text(str(pending - 1))
        expect(page.locator("#fixChangesCount")).to_have_text("1 cambio guardado")
        undone = [page.evaluate(READ_ROW, rid)["OPERADOR"] for rid in ("r-1128", "r-1206", "r-1104")]
        assert undone.count("") == 2 and "JUAN PEREZ" in undone, f"deshacer dejó {undone}"
        print("Deshacer: el operador vuelve a vacío y la incidencia regresa")

        # 4. Licencia: se guarda pero no se ofrece deshacer.
        lic_input = page.locator("#fixList .fix-card", has_text="Licencia").locator(".fix-input")
        lic_input.fill("LIC-777")
        lic_input.press("Enter")
        lic_change = page.locator("#fixChangesList .fix-change").first
        expect(lic_change.locator(".fix-change-locked")).to_contain_text("Catálogos")
        expect(lic_change.locator(".fix-undo-btn")).to_have_count(0)
        print("Licencia: sin Deshacer, con el motivo visible")
        browser.close()

    # El modo sin Supabase deja errores de red esperados; aquí solo importan los de JavaScript.
    js_errors = [e for e in errors if "supabase" not in e.lower() and "fetch" not in e.lower()]
    assert not js_errors, f"errores de JavaScript: {js_errors}"
    print("OK: sin errores de JavaScript")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)
