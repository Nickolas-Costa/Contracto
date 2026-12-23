"""Notificação do Windows ao concluir: texto escapado no XML do aviso e nada fora do Windows."""

import base64
import re
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "app"))

from ports import notificacao


class TestNotificacao(unittest.TestCase):
    def test_texto_vai_escapado_no_xml(self):
        script = notificacao.montar_script("A & B", "<x> 'y'")
        xml = base64.b64decode(re.search(r"FromBase64String\('([^']+)'\)", script).group(1)).decode("utf-8")
        self.assertIn("<text>A &amp; B</text><text>&lt;x&gt; 'y'</text>", xml)
        self.assertIn(f"CreateToastNotifier('{notificacao.AUMID}')", script)

    def test_fora_do_windows_nao_notifica(self):
        with patch.object(notificacao.sys, "platform", "linux"), patch.object(notificacao.threading, "Thread") as thread:
            self.assertFalse(notificacao.notificar("t", "x"))
            thread.assert_not_called()

    def test_aumid_e_o_identificador_do_shell(self):
        conf = (Path(__file__).resolve().parent.parent / "src-tauri" / "tauri.conf.json").read_text(encoding="utf-8")
        self.assertIn(f'"identifier": "{notificacao.AUMID}"', conf)


if __name__ == "__main__":
    unittest.main()
