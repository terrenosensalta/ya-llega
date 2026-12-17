import UIKit
import WebKit
import AudioToolbox
import UserNotifications

/// Abre la versión web de Ya llega y le da lo que Safari no le da dentro de una app:
/// avisos del sistema, vibración y pantalla encendida.
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private let direccion = URL(string: "https://floresalejandroar-mi-colectivo-b8f37b8a.static.hf.space/")!
    private let amarillo = UIColor(red: 1.0, green: 0.788, blue: 0.157, alpha: 1)
    private var webView: WKWebView!
    private let aviso = UILabel()
    private let reintentar = UIButton(type: .system)

    override func loadView() {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()
        let contenido = config.userContentController
        contenido.add(self, name: "yallega")
        contenido.addUserScript(WKUserScript(source: Self.puente(permiso: Self.permisoGuardado()),
                                             injectionTime: .atDocumentStart, forMainFrameOnly: true))
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.backgroundColor = amarillo
        webView.isOpaque = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        view = webView
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        let refresco = UIRefreshControl()
        refresco.addTarget(self, action: #selector(recargar(_:)), for: .valueChanged)
        webView.scrollView.refreshControl = refresco

        aviso.text = "No hay conexión.\nRevisá internet y tocá Reintentar."
        aviso.numberOfLines = 0
        aviso.textAlignment = .center
        aviso.font = .systemFont(ofSize: 24, weight: .semibold)
        aviso.textColor = .black
        reintentar.setTitle("Reintentar", for: .normal)
        reintentar.titleLabel?.font = .systemFont(ofSize: 26, weight: .bold)
        reintentar.backgroundColor = .black
        reintentar.setTitleColor(amarillo, for: .normal)
        reintentar.layer.cornerRadius = 16
        reintentar.contentEdgeInsets = UIEdgeInsets(top: 16, left: 32, bottom: 16, right: 32)
        reintentar.addTarget(self, action: #selector(cargar), for: .touchUpInside)
        for v in [aviso, reintentar] as [UIView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            v.isHidden = true
            view.addSubview(v)
        }
        NSLayoutConstraint.activate([
            aviso.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            aviso.centerYAnchor.constraint(equalTo: view.centerYAnchor, constant: -50),
            aviso.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 24),
            reintentar.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            reintentar.topAnchor.constraint(equalTo: aviso.bottomAnchor, constant: 28),
        ])
        cargar()
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .darkContent }

    @objc private func cargar() {
        mostrarError(false)
        webView.load(URLRequest(url: direccion, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 30))
    }

    @objc private func recargar(_ control: UIRefreshControl) {
        if webView.url == nil { cargar() } else { webView.reload() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { control.endRefreshing() }
    }

    private func mostrarError(_ si: Bool) {
        aviso.isHidden = !si
        reintentar.isHidden = !si
    }

    // MARK: Navegación

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { mostrarError(false) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if webView.url == nil || webView.url?.absoluteString == "about:blank" { mostrarError(true) }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.allow) }
        let esPropia = url.host == direccion.host || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data"
        if action.targetFrame?.isMainFrame == false || esPropia { return decisionHandler(.allow) }
        if url.scheme == "http" || url.scheme == "https" || url.scheme == "tel" || url.scheme == "maps" {
            UIApplication.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { UIApplication.shared.open(url) }
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    // MARK: Cuadros de diálogo de la página

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Listo", style: .default) { _ in completionHandler() })
        present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "No", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "Sí", style: .default) { _ in completionHandler(true) })
        present(a, animated: true)
    }

    // MARK: Puente con la página

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let datos = message.body as? [String: Any], let tipo = datos["tipo"] as? String else { return }
        switch tipo {
        case "permiso":
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { ok, _ in
                let estado = ok ? "granted" : "denied"
                UserDefaults.standard.set(estado, forKey: "permisoAvisos")
                DispatchQueue.main.async {
                    self.webView.evaluateJavaScript("window.__yaPermiso && window.__yaPermiso('\(estado)')")
                }
            }
        case "avisar":
            let c = UNMutableNotificationContent()
            c.title = datos["titulo"] as? String ?? "Ya llega"
            c.body = datos["texto"] as? String ?? ""
            c.sound = .default
            if #available(iOS 15.0, *) { c.interruptionLevel = .timeSensitive }
            UNUserNotificationCenter.current().add(
                UNNotificationRequest(identifier: "yallega-\(Date().timeIntervalSince1970)", content: c, trigger: nil))
            vibrar(veces: 3)
        case "vibrar":
            vibrar(veces: max(1, min(5, datos["veces"] as? Int ?? 1)))
        case "pantalla":
            UIApplication.shared.isIdleTimerDisabled = (datos["encendida"] as? Bool) ?? false
        default:
            break
        }
    }

    private func vibrar(veces: Int) {
        for i in 0..<veces {
            DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(i * 700)) {
                AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
            }
        }
    }

    private static func permisoGuardado() -> String {
        UserDefaults.standard.string(forKey: "permisoAvisos") ?? "default"
    }

    /// Reemplaza Notification, navigator.vibrate y wakeLock por versiones que llaman a la app.
    private static func puente(permiso: String) -> String {
        """
        (function () {
          var nativo = window.webkit.messageHandlers.yallega;
          var enviar = function (m) { try { nativo.postMessage(m); } catch (e) {} };
          var espera = [];
          function Aviso(titulo, op) { enviar({ tipo: "avisar", titulo: String(titulo || ""), texto: (op && op.body) || "" }); }
          Aviso.permission = "\(permiso)";
          Aviso.requestPermission = function (cb) {
            return new Promise(function (ok) {
              if (Aviso.permission !== "default") { cb && cb(Aviso.permission); return ok(Aviso.permission); }
              espera.push(function (p) { cb && cb(p); ok(p); });
              enviar({ tipo: "permiso" });
            });
          };
          window.__yaPermiso = function (p) { Aviso.permission = p; espera.splice(0).forEach(function (f) { f(p); }); };
          try { Object.defineProperty(window, "Notification", { value: Aviso, configurable: true, writable: true }); }
          catch (e) { window.Notification = Aviso; }
          if (window.ServiceWorkerRegistration) {
            ServiceWorkerRegistration.prototype.showNotification = function (t, op) { Aviso(t, op); return Promise.resolve(); };
          }
          navigator.vibrate = function (p) {
            var n = Array.isArray(p) ? Math.ceil(p.length / 2) : (p ? 1 : 0);
            if (n) enviar({ tipo: "vibrar", veces: n });
            return true;
          };
          var lock = { request: function () {
            enviar({ tipo: "pantalla", encendida: true });
            return Promise.resolve({ released: false, release: function () { enviar({ tipo: "pantalla", encendida: false }); return Promise.resolve(); },
                                     addEventListener: function () {}, removeEventListener: function () {} });
          } };
          try { Object.defineProperty(navigator, "wakeLock", { value: lock, configurable: true }); } catch (e) {}
          window.__esAppIOS = true;
        })();
        """
    }
}
