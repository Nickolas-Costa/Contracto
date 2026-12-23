"""Integração HTTP real em porta loopback; sem TestClient ou nova dependência."""
import concurrent.futures
import copy
import io
import json
import logging
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from types import SimpleNamespace
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "app"))
from api.jobs import ApiError, Jobs
from api.models import ComposeInput, JobState
from api.selections import SelectionError, Selections
from server import LocalServer
from services.generator_service import ResultadoGeracao
from utils.profile_manager import CampoEntrada, FormularioModelo, Perfil


class TestLocalAPI(unittest.TestCase):
    def test_preview_recalculates_without_creating_job(self):
        for profile in self.server.jobs.profiles.values():
            profile.campos_entrada = [CampoEntrada(id="valor", rotulo="Valor", tipo="MOEDA"),
                                     CampoEntrada(id="total", rotulo="Total", tipo="MOEDA", calculo="valor + valor")]
        body = copy.deepcopy(self.payload)
        body.pop("output_id")
        body["participants"][0]["campos_dinamicos"] = {"valor": "12,50", "total": "999,00"}
        status, result = self.http("/api/v1/profiles/preview", body)
        self.assertEqual(status, 200)
        self.assertEqual(result["values"][0]["total"], "25,00")
        self.assertFalse(result["issues"])
        self.assertFalse(self.server.jobs._states)

    def test_idempotent_generation_and_conflicting_reuse(self):
        body = dict(self.payload, request_id="a" * 32)
        status, first = self.http("/api/v1/jobs/generate", body)
        self.assertEqual(status, 202)
        status, second = self.http("/api/v1/jobs/generate", body)
        self.assertEqual(status, 202)
        self.assertEqual(first["job_id"], second["job_id"])
        self.assertEqual(len(self.server.jobs._states), 1)
        changed = copy.deepcopy(body)
        changed["participants"][0]["nome_completo"] = "Outra Pessoa QA"
        status, error = self.http("/api/v1/jobs/generate", changed)
        self.assertEqual(status, 409)
        self.assertEqual(error["code"], "request_conflict")

    def setUp(self):
        # Mesmo isolamento de test_p0_release: finalizadores de tkinter.font
        # após testes Tk podem travar o worker do Uvicorn em json.dump.
        import gc
        gc.collect()
        self.temp = tempfile.TemporaryDirectory(prefix="contracto-api-test-")
        self.root = Path(self.temp.name)
        self.env = patch.dict(os.environ, {"APPDATA": self.temp.name, "LOCALAPPDATA": self.temp.name})
        self.env.start()
        from reportlab.pdfgen import canvas
        self.template = self.root / "template.pdf"
        doc = canvas.Canvas(str(self.template))
        doc.acroForm.textfield(name="NOME", x=50, y=700, width=300, height=20)
        doc.showPage()
        doc.save()
        self.profile = Perfil(nome="Teste", modo_fluxo="formulario_simples", formato_saida="PDF",
                              formularios=[FormularioModelo("DOC", str(self.template), mapeamento={"NOME": "participante.nome"})])
        self.server = LocalServer([self.profile]).start()
        self.addCleanup(self.cleanup)
        self.output = self.root / "output"
        self.output.mkdir()
        self.output_id = self.server.jobs.selections.register(self.output, "directory")
        self.profile_id = next(iter(self.server.jobs.profiles))
        self.participant = {"nome_completo": "Pessoa Sintética", "cpf": "52998224725",
                            "data_assinatura": "13/09/2026", "local_assinatura": "CAMOCIM-CE"}
        self.payload = {"profile_ids": [self.profile_id], "participants": [self.participant], "output_id": self.output_id}

    def cleanup(self):
        self.server.close()
        self.env.stop()
        self.temp.cleanup()

    def http(self, path, data=None, method=None, headers=None, raw=None):
        h = {"Authorization": f"Bearer {self.server.token}", "Origin": self.server.origin,
             "Content-Type": "application/json"}
        for k, v in (headers or {}).items():
            if v is None:
                h.pop(k, None)
            else:
                h[k] = v
        body = raw if raw is not None else (json.dumps(data).encode() if data is not None else None)
        req = Request(self.server.origin + path, data=body, headers=h, method=method or ("POST" if body is not None else "GET"))
        ultimo_erro = None
        for _ in range(2):
            try:
                response = build_opener(ProxyHandler({})).open(req, timeout=5)
                break
            except HTTPError as exc:
                response = exc
                break
            except (ConnectionAbortedError, ConnectionResetError) as exc:
                ultimo_erro = exc
        else:
            raise ultimo_erro
        with response:
            return response.status, json.loads(response.read())

    def wait_job(self, key):
        for _ in range(150):
            status, job = self.http(f"/api/v1/jobs/{key}")
            self.assertEqual(status, 200)
            if job["status"] in {"completed", "failed", "cancelled"}:
                return job
            time.sleep(0.02)
        self.fail("Trabalho não terminou")

    def test_health_and_no_paths_in_capabilities_or_catalog(self):
        for route in ("health", "capabilities", "profiles"):
            status, data = self.http("/api/v1/" + route)
            self.assertEqual(status, 200)
            self.assertNotIn(str(self.root), json.dumps(data))

    def test_auth_origin_host_methods(self):
        for headers, expected in [({"Authorization": None}, 401), ({"Authorization": "Bearer wrong"}, 401),
                                  ({"Origin": "null"}, 403), ({"Origin": None}, 403),
                                  ({"Origin": "https://evil.invalid"}, 403), ({"Host": "evil.invalid"}, 403)]:
            self.assertEqual(self.http("/api/v1/health", headers=headers)[0], expected)
        self.assertEqual(self.http("/api/v1/health", method="DELETE")[0], 405)
        self.assertEqual(self.http("/api/v1/health?token=secret")[0], 400)
        self.assertEqual(self.http("/docs")[0], 404)
        self.assertEqual(self.http("/openapi.json")[0], 404)

    def test_invalid_json_size_and_paths_rejected(self):
        for payload in ({**self.payload, "pasta_saida": str(self.root)},
                        {**self.payload, "output_id": "../../escape"},
                        {**self.payload, "participants": []}):
            status, response = self.http("/api/v1/jobs/generate", payload)
            self.assertEqual(status, 422)
            self.assertNotIn(self.participant["cpf"], json.dumps(response))
        self.assertEqual(self.http("/api/v1/jobs/generate", raw=b"{")[0], 422)
        self.assertEqual(self.http("/api/v1/jobs/generate", raw=b"x" * (1024 * 1024 + 1))[0], 413)
        self.assertEqual(self.http("/api/v1/jobs/generate", self.payload, headers={"Content-Type": "text/plain"})[0], 415)
        self.assertFalse(list(self.output.iterdir()))

    def test_system_repair_maps_service_result(self):
        # Regressão: o endpoint precisa chamar o serviço real de reparo (nome
        # do módulo errado deixava o recurso morto mesmo com HTTP 200).
        alvo = "services.system_repair_service.executar_diagnostico_e_reparo"
        with patch(alvo, return_value=SimpleNamespace(sucesso=True, titulo="Reparo Concluído")):
            status, body = self.http("/api/v1/system/repair", {})
        self.assertEqual(status, 200)
        self.assertEqual((body["status"], body["message"]), ("success", "Reparo Concluído"))
        with patch(alvo, return_value=SimpleNamespace(sucesso=False, titulo="Com Alertas")):
            self.assertEqual(self.http("/api/v1/system/repair", {})[1]["status"], "warning")
        with patch(alvo, side_effect=RuntimeError("detalhe interno")):
            status, body = self.http("/api/v1/system/repair", {})
        self.assertEqual(status, 200)
        self.assertEqual(body["status"], "error")
        self.assertNotIn("detalhe interno", json.dumps(body))

    def test_unknown_selection_profile_and_job(self):
        self.assertEqual(self.http("/api/v1/jobs/generate", {**self.payload, "output_id": "a" * 32})[0], 422)
        self.assertEqual(self.http("/api/v1/profiles/compose", {"profile_ids": ["b" * 32]})[0], 404)
        self.assertEqual(self.http("/api/v1/jobs/absent")[0], 404)
        self.assertEqual(self.http("/api/v1/jobs/absent/cancel", {})[0], 404)

    def test_compose_conflict(self):
        first = self.server.jobs.profiles[self.profile_id]
        first.campos_entrada = [CampoEntrada("campo", "Campo", tipo="TEXTO")]
        second = copy.deepcopy(first)
        second.campos_entrada[0].tipo = "DATA"
        self.server.jobs.profiles["c" * 32] = second
        self.assertEqual(self.http("/api/v1/profiles/compose", {"profile_ids": [self.profile_id]})[0], 200)
        self.assertEqual(self.http("/api/v1/profiles/compose", {"profile_ids": [self.profile_id, "c" * 32]})[0], 409)

    def test_generate_without_word_gs_then_process_keeps_original(self):
        with patch("api.jobs.capabilities", return_value={"word": False, "ghostscript": False, "pdf": True}):
            status, job = self.http("/api/v1/jobs/generate", {**self.payload, "manter_editavel": True})
            self.assertEqual(status, 202, job)
            generated = self.wait_job(job["job_id"])
            self.assertEqual(generated["status"], "completed", generated)
            self.assertEqual(len(generated["files"]), len(generated["file_ids"]))
            self.assertEqual(generated["files"][0]["origin"], "generated")
            self.assertEqual(generated["files"][0]["participants"], [1])
            self.assertGreater(generated["files"][0]["size_bytes"], 0)
            self.assertNotIn(str(self.root), json.dumps(generated["files"]))
            original = self.server.jobs.selections.resolve(generated["file_ids"][0], "file")
            from pypdf import PdfReader
            with original.open("rb") as stream:
                self.assertEqual(PdfReader(stream).get_fields()["NOME"]["/V"], self.participant["nome_completo"])
            status, process = self.http("/api/v1/jobs/process", {
                "participants": [self.participant], "output_id": self.output_id,
                "file_ids": generated["file_ids"], "format": "PDF"})
            self.assertEqual(status, 202)
            processed = self.wait_job(process["job_id"])
            self.assertEqual(processed["status"], "completed")
            self.assertEqual(processed["files"][0]["origin"], "generated")
            self.assertEqual(processed["files"][0]["participants"], [1])
            self.assertTrue(original.is_file())
            self.assertFalse(list(self.output.glob(".contracto-*")))

    def test_missing_capabilities_reject_before_job(self):
        rtf = self.root / "input.rtf"
        rtf.write_text(r"{\rtf1 test}")
        file_id = self.server.jobs.selections.register(rtf, "file")
        payload = {"participants": [self.participant], "output_id": self.output_id,
                   "attachments": [{"file_id": file_id, "document_type": "CONTRATO"}]}
        with patch("api.jobs.capabilities", return_value={"word": False, "ghostscript": False}):
            self.assertEqual(self.http("/api/v1/jobs/process", payload)[1]["code"], "word_unavailable")
            self.assertEqual(self.http("/api/v1/jobs/process", {**payload, "format": "PDF/A-2b"})[1]["code"], "ghostscript_unavailable")
        self.assertFalse(self.server.jobs._states)

    def test_cancel_running_and_queued_cleanup(self):
        started = threading.Event()
        def blocking(_participants, _profiles, folder, cancel_event, **kwargs):
            (folder / "partial.pdf").write_bytes(b"partial")
            started.set()
            cancel_event.wait(5)
            from services.pdfa_converter import ProcessoCanceladoError
            raise ProcessoCanceladoError()
        with patch("services.generator_service.gerar_documentos_de_perfis", side_effect=blocking):
            _, first = self.http("/api/v1/jobs/generate", self.payload)
            self.assertTrue(started.wait(2))
            _, second = self.http("/api/v1/jobs/generate", self.payload)
            self.assertEqual(self.http(f"/api/v1/jobs/{second['job_id']}/cancel", {})[1]["status"], "cancelled")
            self.http(f"/api/v1/jobs/{first['job_id']}/cancel", {})
            self.assertEqual(self.wait_job(first["job_id"])["status"], "cancelled")
        # O estado terminal deve corresponder ao fim da limpeza.
        self.assertFalse(list(self.output.iterdir()))

    def test_worker_errors_do_not_leak_and_next_job_runs(self):
        output = io.StringIO()
        handler = logging.StreamHandler(output)
        logger = logging.getLogger("contracto")
        logger.addHandler(handler)
        try:
            def fail(*args, **kwargs):
                from utils.logger import obter_logger
                obter_logger("geracao").error("private %s %s", self.participant, self.root)
                raise ValueError(str(self.root) + self.participant["cpf"])
            with patch("services.generator_service.gerar_documentos_de_perfis", side_effect=fail):
                _, job = self.http("/api/v1/jobs/generate", self.payload)
                result = self.wait_job(job["job_id"])
            self.assertEqual(result["status"], "failed")
            self.assertNotIn(str(self.root), json.dumps(result) + output.getvalue())
            self.assertNotIn(self.participant["cpf"], json.dumps(result) + output.getvalue())
            _, job = self.http("/api/v1/jobs/generate", self.payload)
            self.assertEqual(self.wait_job(job["job_id"])["status"], "completed")
        finally:
            logger.removeHandler(handler)

    def test_concurrent_submissions_unique_complete(self):
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            results = list(pool.map(lambda _: self.http("/api/v1/jobs/generate", self.payload), range(12)))
        keys = [r[1]["job_id"] for r in results]
        self.assertEqual(len(set(keys)), 12)
        for key in keys:
            self.assertEqual(self.wait_job(key)["status"], "completed")

    def test_shutdown_invalidates_token_selections_and_socket(self):
        port = int(self.server.authority.split(":")[1])
        self.server.close()
        self.assertEqual(self.server.token, "")
        with self.assertRaises(SelectionError):
            self.server.jobs.selections.resolve(self.output_id, "directory")
        with socket.socket() as sock:
            self.assertNotEqual(sock.connect_ex(("127.0.0.1", port)), 0)

    def test_declared_required_field_rejected_over_http(self):
        self.server.jobs.profiles[self.profile_id].campos_entrada = [CampoEntrada("renda", "Renda", tipo="MOEDA")]
        status, result = self.http("/api/v1/jobs/generate", self.payload)
        self.assertEqual(status, 422)
        self.assertEqual(result["code"], "invalid_fields")
        self.assertEqual(result["issues"], [{"participant": 1, "field": "renda"}])
        self.assertFalse(self.server.jobs._states)

    def test_bridge_opens_only_completed_result_by_id(self):
        from webview_shell import ShellBridge
        from unittest.mock import Mock
        bridge = ShellBridge(self.server)
        window = Mock()
        window.get_current_url.return_value = None
        bridge._attach(window)
        self.assertFalse(bridge.open_result(str(self.root))["ok"])
        _, job = self.http("/api/v1/jobs/generate", self.payload)
        self.assertEqual(self.wait_job(job["job_id"])["status"], "completed")
        with patch("utils.files_fs.abrir_pasta", return_value=True) as open_folder:
            self.assertTrue(bridge.open_result(job["job_id"])["ok"])
            # Formulario simples publica na própria pasta escolhida (sem subpasta).
            self.assertEqual(open_folder.call_args.args[0].resolve(), self.output.resolve())

    def test_generate_contract_uses_legible_subfolder_and_process_final_folder(self):
        self.server.jobs.profiles[self.profile_id].modo_fluxo = "contrato"
        # Modo Contrato exige endereço do participante principal.
        self.participant["endereco"] = "Rua QA, 1"
        status, job = self.http("/api/v1/jobs/generate", self.payload)
        self.assertEqual(status, 202, job)
        generated = self.wait_job(job["job_id"])
        self.assertEqual(generated["status"], "completed")
        gerados = self.output / "Contrato Pessoa (gerados)"
        self.assertTrue(gerados.is_dir())
        self.assertTrue(any(p.is_file() for p in gerados.iterdir()))
        pstatus, process = self.http("/api/v1/jobs/process", {
            "participants": [self.participant], "output_id": self.output_id,
            "file_ids": generated["file_ids"], "format": "PDF"})
        self.assertEqual(pstatus, 202, process)
        self.assertEqual(self.wait_job(process["job_id"])["status"], "completed")
        # Sem pasta-mãe do cliente: PDF-A/ direto na pasta escolhida, e a de gerados é descartada.
        final = self.output / "PDF-A"
        self.assertTrue(any(p.is_file() for p in final.iterdir()))
        # O nome final é o do documento, sem o prefixo "1-" da cópia de trabalho.
        self.assertEqual([p.name for p in final.iterdir() if p.is_file()],
                         [p["name"] for p in generated["files"]])
        self.assertFalse(gerados.exists())
        self.assertFalse((self.output / "Contrato Pessoa").exists())
        self.assertEqual(sorted(p.name for p in self.output.iterdir()), ["PDF-A", "Pessoa.contracto"])  # "(gerados)" some; a cópia dos dados fica
        # Segunda execução: colisão não sobrescreve (sufixo no arquivo).
        _, job2 = self.http("/api/v1/jobs/generate", self.payload)
        generated2 = self.wait_job(job2["job_id"])
        pstatus, again = self.http("/api/v1/jobs/process", {
            "participants": [self.participant], "output_id": self.output_id,
            "file_ids": generated2["file_ids"], "format": "PDF"})
        self.assertEqual(pstatus, 202, again)
        self.assertEqual(self.wait_job(again["job_id"])["status"], "completed")
        self.assertTrue(any("(2)" in p.name for p in final.iterdir()))

    def test_gerado_preso_em_leitor_nao_derruba_processo_publicado(self):
        """Regressão: PDF gerado aberto num leitor (PermissionError ao apagar) marcava como falho um trabalho já publicado."""
        self.server.jobs.profiles[self.profile_id].modo_fluxo = "contrato"
        self.participant["endereco"] = "Rua QA, 1"
        _, job = self.http("/api/v1/jobs/generate", self.payload)
        generated = self.wait_job(job["job_id"])
        original = Path.unlink

        def preso(caminho, *args, **kwargs):
            if caminho.parent.name.endswith(" (gerados)"):
                raise PermissionError("em uso por outro processo")
            return original(caminho, *args, **kwargs)

        with patch.object(Path, "unlink", preso):
            _, process = self.http("/api/v1/jobs/process", {
                "participants": [self.participant], "output_id": self.output_id,
                "file_ids": generated["file_ids"], "format": "PDF"})
            done = self.wait_job(process["job_id"])
        self.assertEqual(done["status"], "completed", done)
        self.assertTrue(any(p.is_file() for p in (self.output / "PDF-A").iterdir()))

    def test_undeclared_dynamic_field_rejected(self):
        participant = {**self.participant, "campos_dinamicos": {"undeclared": "value"}}
        status, result = self.http("/api/v1/jobs/generate", {**self.payload, "participants": [participant]})
        self.assertEqual(status, 422)
        self.assertEqual(result["code"], "unknown_fields")

    def test_process_cancellation_cleans_partial_and_keeps_input(self):
        file_id = self.server.jobs.selections.register(self.template, "file")
        started = threading.Event()
        def blocking(folder, *_args, cancel_event, **kwargs):
            (folder / "partial.pdf").write_bytes(b"partial")
            started.set()
            cancel_event.wait(3)
            from services.pdfa_converter import ProcessoCanceladoError
            raise ProcessoCanceladoError()
        with patch("services.stage2_service.executar_etapa2", side_effect=blocking):
            _, job = self.http("/api/v1/jobs/process", {"participants": [self.participant],
                                "output_id": self.output_id, "file_ids": [file_id]})
            self.assertTrue(started.wait(1))
            self.http(f"/api/v1/jobs/{job['job_id']}/cancel", {})
            self.assertEqual(self.wait_job(job["job_id"])["status"], "cancelled")
        self.assertTrue(self.template.is_file())
        self.assertFalse(list(self.output.iterdir()))

    def test_shutdown_waits_for_cleanup_of_active_job(self):
        started = threading.Event()
        def blocking(_participants, _profiles, folder, cancel_event, **kwargs):
            (folder / "partial.pdf").write_bytes(b"partial")
            started.set()
            cancel_event.wait(3)
            from services.pdfa_converter import ProcessoCanceladoError
            raise ProcessoCanceladoError()
        with patch("services.generator_service.gerar_documentos_de_perfis", side_effect=blocking):
            self.http("/api/v1/jobs/generate", self.payload)
            self.assertTrue(started.wait(1))
            self.server.close()
        self.assertFalse(list(self.output.iterdir()))


class TestJobLimit(unittest.TestCase):
    def test_finished_jobs_are_evicted_but_active_ones_keep_the_limit(self):
        jobs = Jobs(profiles=[], max_jobs=2)
        self.addCleanup(jobs.close)
        a, b, fa, fb = ("%032x" % n for n in range(4))
        jobs._states = {a: JobState(job_id=a, status="completed", file_ids=[fa]),
                        b: JobState(job_id=b, status="completed", file_ids=[fb])}
        jobs._requests = {"r": ("fp", a)}
        jobs._outputs = {a: "out"}
        jobs._file_details = {fa: {}, fb: {}}
        gate = threading.Event()
        self.addCleanup(gate.set)
        novo = jobs._submit("x", lambda *_: gate.wait(5))
        self.assertEqual(len(jobs._states), 2)
        self.assertNotIn(a, jobs._states)
        self.assertEqual((jobs._requests, jobs._outputs, set(jobs._file_details)), ({}, {}, {fb}))
        jobs._states[b].status = "running"
        with self.assertRaises(ApiError) as erro:
            jobs._submit("x", lambda *_: None)
        self.assertEqual(erro.exception.code, "job_limit")
        self.assertIn(novo.job_id, jobs._states)


class TestSelections(unittest.TestCase):
    def test_expiry_and_wrong_kind(self):
        with tempfile.TemporaryDirectory() as folder:
            selections = Selections(ttl=0)
            key = selections.register(Path(folder), "directory")
            with self.assertRaises(SelectionError):
                selections.resolve(key, "directory")
            selections = Selections()
            key = selections.register(Path(folder), "directory")
            with self.assertRaises(SelectionError):
                selections.resolve(key, "file")

    def test_import_without_tk(self):
        code = "import app.server,sys; assert not any(x in sys.modules for x in ('tkinter','customtkinter','ui.main_window'))"
        subprocess.run([sys.executable, "-c", code], check=True, capture_output=True)


if __name__ == "__main__":
    unittest.main()
