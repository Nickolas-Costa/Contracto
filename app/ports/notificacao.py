"""Notificação do Windows (central de ações) quando um trabalho termina com o app em segundo plano.

Sem pacote novo: o PowerShell 5.1 do Windows chama Windows.UI.Notifications, como no OCR. Um app sem pacote só
notifica com um AppUserModelID registrado: o nome e o ícone ficam em HKCU\\Software\\Classes\\AppUserModelId\\<id>.
"""
import base64
import subprocess
import sys
import threading
from xml.sax.saxutils import escape

from utils.resource_path import caminho_recurso

AUMID = "br.com.contracto.app"  # o mesmo `identifier` do src-tauri/tauri.conf.json

_PS = r"""
$ErrorActionPreference = 'Stop'
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('{xml}')))
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{aumid}').Show([Windows.UI.Notifications.ToastNotification]::new($xml))
"""


def _registrar() -> None:
    import winreg
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, rf"Software\Classes\AppUserModelId\{AUMID}") as chave:
        winreg.SetValueEx(chave, "DisplayName", 0, winreg.REG_SZ, "Contracto")
        icone = caminho_recurso("assets", "icons", "app_icon.png")
        if icone.exists():
            winreg.SetValueEx(chave, "IconUri", 0, winreg.REG_SZ, str(icone))


def montar_script(titulo: str, texto: str) -> str:
    xml = (f'<toast><visual><binding template="ToastGeneric"><text>{escape(titulo)}</text><text>{escape(texto)}</text>'
           f'</binding></visual></toast>')
    return _PS.replace("{xml}", base64.b64encode(xml.encode("utf-8")).decode()).replace("{aumid}", AUMID)


def _mostrar(titulo: str, texto: str) -> None:
    try:
        _registrar()
        script = base64.b64encode(montar_script(titulo, texto).encode("utf-16-le")).decode()
        subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand", script],
                       capture_output=True, timeout=15, check=False, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.TimeoutExpired):
        pass  # aviso de cortesia: sem notificação, o trabalho continua concluído e visível no app


def notificar(titulo: str, texto: str) -> bool:
    """Mostra a notificação sem esperar o PowerShell; fora do Windows não faz nada."""
    if sys.platform != "win32":
        return False
    threading.Thread(target=_mostrar, args=(titulo, texto), daemon=True).start()
    return True
