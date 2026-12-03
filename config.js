/**
 * Configuración del frontend.
 * API_URL: URL /exec del Web App de Apps Script (Implementar › Gestionar implementaciones).
 *
 * En localhost la app usa el simulador local (carpeta dev/), sin tocar Google.
 * Para probar en localhost contra el backend real, abre: http://localhost:8080/web/?remoto
 */
(function () {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  window.CONFIG = {
    API_URL: 'https://script.google.com/macros/s/AKfycbxw33q-HxB94X1L3Am19mdurcDIXqlG7lih434xcaqhVyiZCMmbRNOaiecCWf-xD1eSFA/exec',
    MODO_LOCAL: local && !new URLSearchParams(location.search).has('remoto'),
    VERSION: '1.5.0-escritorio'
  };
})();
