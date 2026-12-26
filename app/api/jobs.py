"""Fachada da fila: operações separadas, snapshots privados e publicação isolada."""
import copy
import hashlib
import json
import re
import secrets
import shutil
import tempfile
import threading
from dataclasses import asdict
from pathlib import Path

from models.participant import Participant
from ports import binaries
from services.html_form_service import EXTENSOES_HTML, recursos_locais
from services.pdfa_converter import ProcessoCanceladoError
from services.profile_composer import combinar_perfis, preencher_equivalencias
from services.form_validation import preparar_participantes
from services.queue_manager import QueueManager
from services.process_folder_service import criar_estrutura_pastas
from utils import config_manager
from utils.cpf_validator import validar_cpf
from utils.filename_utils import nome_pasta_processo
from utils.logger import contexto_log_api, obter_logger
from utils import profile_manager
from utils.profile_manager import PARTES_ENDERECO, carregar_perfis
from utils.resource_path import modelo_configurado, versoes_do_modelo

from .models import Error, JobState, FileResult
from .selections import SelectionError, Selections


class ApiError(Exception):
    def __init__(self, code, message, status=400, issues=None):
        self.code, self.message, self.status = code, message, status
        self.issues = issues or []
        super().__init__(message)


def _falha(exc):
    """Erro do trabalho para a tela: sem texto cru do sistema nem caminho (GAP-05)."""
    if isinstance(exc, ApiError):
        return Error(code=exc.code, message=exc.message)
    if isinstance(exc, OSError) or isinstance(exc.__cause__, OSError):
        return Error(code="write_failed", message="Não foi possível gravar na pasta escolhida. Feche os documentos dela que estiverem abertos ou escolha outra pasta.")
    return Error(code="job_failed", message="Operação não concluída; confira os documentos e selecione novamente")


def capabilities():
    return {"word": binaries.word_status().disponivel,
            "ghostscript": binaries.ghostscript_status().disponivel,
            "pdf": True,
            "convert_in": [".pdf", ".rtf", ".doc", ".docx"],
            "convert_out": ["PDF", "PDF/A-2b"]}


def _destino_unico(output: Path, nome: str) -> Path:
    """Primeiro caminho livre para a pasta do trabalho, sem sobrescrever nada."""
    destino = output / nome
    contador = 1
    while destino.exists():
        contador += 1
        destino = output / f"{nome} ({contador})"
    return destino


def _mover_inline(output: Path, files: list[Path]) -> list[Path]:
    """Publica os arquivos direto na pasta escolhida (Simples/Conversão).

    Sufixo " (2)" evita sobrescrever arquivos existentes.
    shortcut: se o processo for interrompido no meio da movimentação, parte dos
    arquivos já publicados permanece; atualizar se a publicação precisar ser
    tudo-ou-nada nesses modos.
    """
    ocupados = {p.name.lower() for p in output.iterdir() if p.is_file()}
    finais = []
    for source in files:
        nome, contador = source.name, 1
        while nome.lower() in ocupados:
            contador += 1
            nome = f"{source.stem} ({contador}){source.suffix}"
        ocupados.add(nome.lower())
        alvo = output / nome
        shutil.move(str(source), str(alvo))
        finais.append(alvo)
    return finais


def _guardar_modelo(origem: Path, perfil) -> Path:
    """Copia o modelo escolhido (e a logo de um HTML) para a pasta de dados do app.

    O perfil passa a apontar para a cópia: o original pode ser movido ou apagado sem quebrar o perfil.
    """
    nome = re.sub(r"[^\w\- ]", "_", perfil.identificador or perfil.nome).strip() or "perfil"
    pasta = profile_manager._caminho_perfis().parent / "modelos" / nome
    if origem.parent == pasta:
        return origem
    extras = recursos_locais(origem) if origem.suffix.lower() in EXTENSOES_HTML else []
    faltam = [r for r in extras if not (origem.parent / r).is_file()]
    if faltam:
        raise ApiError("invalid_template", "Coloque na mesma pasta do HTML: " + ", ".join(faltam), 422)
    nova = pasta.with_name(nome + ".novo")
    shutil.rmtree(nova, ignore_errors=True)
    nova.mkdir(parents=True)
    for arquivo in [origem.name, *extras]:
        shutil.copy2(origem.parent / arquivo, nova / arquivo)
    shutil.rmtree(pasta, ignore_errors=True)  # cópia anterior deste perfil (do próprio app)
    nova.rename(pasta)
    return pasta / origem.name


class Jobs:
    def __init__(self, profiles=None, max_jobs=200):
        self.selections = Selections()
        self.queue = QueueManager()
        self._lock = threading.RLock()
        self._closed = False
        self._states = {}
        self._requests = {}
        self._outputs = {}
        self._intake_dir = None
        self._file_details = {}
        self.max_jobs = max_jobs
        self._injetados = profiles is not None  # perfis sintéticos (testes) não existem no disco
        with contexto_log_api():
            self.profiles = {secrets.token_hex(16): copy.deepcopy(p)
                             for p in (profiles if profiles is not None else carregar_perfis())}

    @staticmethod
    def _tabelas(campos):
        """Injeta as sugestões (e o item padrão) das Configurações nos campos com `fonte_opcoes`."""
        config = config_manager.carregar_config()
        for campo in campos:
            fonte = campo.get("fonte_opcoes")
            if not fonte:
                continue
            itens = [i for i in config.get(fonte, []) if isinstance(i, dict)]
            campo["sugestoes"] = itens
            padrao = next((i for i in itens if i.get("prefeitura") == config.get(fonte + "_padrao")),
                          itens[0] if itens else None)
            if padrao:
                campo["valor_padrao"] = padrao.get("prefeitura", campo.get("valor_padrao", ""))
                for alvo in campos:
                    chave = campo.get("preenche", {}).get(alvo["id"])
                    if chave:
                        alvo["valor_padrao"] = padrao.get(chave, "")
        return campos

    def catalog(self):
        # Caminhos e mapeamentos internos dos templates nunca saem pelo HTTP.
        return [{"profile_id": key, "name": p.nome, "mode": p.modo_fluxo, "category": p.categoria,
                 "max_participants": p.max_participantes,
                 "formularios": [{"nome": f.nome, "geracao": f.geracao} for f in p.formularios],
                 "documentos_extras": [{"rotulo": d.rotulo, "nome_padrao": d.nome_padrao}
                                        for d in p.documentos_extras],
                 "template": self._modelo(p),
                 "fields": self._tabelas([asdict(c) for c in p.campos_entrada])}
                for key, p in self.profiles.items()]

    @staticmethod
    def _modelo(p):
        """Versão em uso, versões disponíveis e, se houver, só o nome do arquivo escolhido pelo usuário."""
        if not p.formularios:
            return None
        f = p.formularios[0]
        return {"version": f.recurso, "file": Path(f.caminho).name if f.caminho else "",
                "versions": [{"id": k, "label": v} for k, v in versoes_do_modelo(f.recurso).items()]}

    def set_template(self, key, request):
        """Troca o arquivo do 1º formulário do perfil e salva no perfil do usuário."""
        if (request.version is None) == (request.file_id is None):
            raise ApiError("invalid_template", "Informe a versão ou o arquivo do modelo")
        with self._lock:
            perfil = self.profiles.get(key)
        if perfil is None or not perfil.formularios:
            raise ApiError("profile_not_found", "Modelo não encontrado", 404)
        form = perfil.formularios[0]
        candidatos = versoes_do_modelo(form.recurso) or {form.recurso: ""}
        if request.file_id:
            from services.generator_service import resolver_caminho_formulario
            caminho = self.selections.resolve(request.file_id, "template")
            html = caminho.suffix.lower() in EXTENSOES_HTML
            # O mapeamento depende do tipo: um HTML só entra numa versão HTML (e PDF numa PDF).
            e_html = lambda c: c is not None and c.suffix.lower() in EXTENSOES_HTML
            mesmo_tipo = [r for r in candidatos if e_html(modelo_configurado(r) if r else resolver_caminho_formulario(form)) == html]
            if not mesmo_tipo:
                raise ApiError("invalid_template", f"Este modelo não aceita arquivo {'HTML' if html else 'PDF'}", 422)
            recurso = form.recurso if form.recurso in mesmo_tipo else mesmo_tipo[0]
            with contexto_log_api():
                caminho = _guardar_modelo(caminho, perfil)
        else:
            if request.version not in candidatos:
                raise ApiError("invalid_template", "Versão não disponível para este modelo", 422)
            caminho, recurso = "", request.version
        with contexto_log_api():
            salvo = profile_manager.obter_perfil(perfil.nome)
            if salvo is None or not salvo.formularios:
                raise ApiError("profile_not_found", "Modelo não encontrado", 404)
            salvo.formularios[0].caminho, salvo.formularios[0].recurso = str(caminho), recurso
            profile_manager.atualizar_perfil(perfil.nome, salvo)
        self.refresh_profiles()
        return {"status": "updated", "template": self._modelo(salvo)}

    def refresh_profiles(self):
        """Recarrega o catálogo do disco após CRUD, preservando os IDs da
        sessão para não invalidar seleções/composições já feitas na UI.
        Perfis injetados no construtor (sintéticos de teste, sem par no
        disco) são mantidos; fora isso, o que saiu do disco sai do catálogo."""
        with self._lock:
            atuais = {(p.identificador or p.nome): (key, p) for key, p in self.profiles.items()}
            with contexto_log_api():
                disco = carregar_perfis()
            chaves_disco = {(p.identificador or p.nome) for p in disco}
            por_chave = {}
            for perfil in disco:
                chave = perfil.identificador or perfil.nome
                antiga = atuais.get(chave)
                por_chave[antiga[0] if antiga else secrets.token_hex(16)] = copy.deepcopy(perfil)
            for chave, (key, perfil) in atuais.items():
                if self._injetados and chave not in chaves_disco:
                    por_chave[key] = perfil
            self.profiles = por_chave

    def _profiles(self, ids):
        if len(ids) != len(set(ids)):
            raise ApiError("duplicate_profiles", "Não repita modelos")
        try:
            profiles = [copy.deepcopy(self.profiles[key]) for key in ids]
        except KeyError:
            raise ApiError("profile_not_found", "Modelo não encontrado", 404) from None
        if len(profiles) > 1 and any(p.modo_fluxo != "formulario_simples" for p in profiles):
            raise ApiError("incompatible_profiles", "Somente modelos simples podem ser combinados")
        return profiles

    def compose(self, request):
        profiles = self._profiles(request.profile_ids)
        result = combinar_perfis(profiles)
        if result.erros or result.perfil is None:
            raise ApiError("incompatible_profiles", "Modelos com campos incompatíveis", 409)
        perfil = result.perfil
        return {"profile_ids": request.profile_ids,
                "max_participants": perfil.max_participantes,
                "usar_paginacao": perfil.usar_paginacao,
                "paginas": perfil.obter_abas_disponiveis(),
                "agrupamento_paginas": dict(perfil.agrupamento_paginas),
                "formularios": [{"nome": f.nome, "geracao": f.geracao} for f in perfil.formularios],
                "documentos_extras": [{"rotulo": d.rotulo, "nome_padrao": d.nome_padrao}
                                       for d in perfil.documentos_extras],
                "fields": self._tabelas([asdict(c) for c in perfil.campos_entrada])}

    def _participants(self, values):
        result, issues = [], []
        for index, value in enumerate(values, 1):
            data = value.model_dump(exclude_unset=True)
            dynamic = data.get("campos_dinamicos", {})
            for key in ("endereco", "data_assinatura", "local_assinatura", "nome_completo", "cpf"):
                if key in data and key in dynamic and data[key] != dynamic[key]:
                    issues.append({"participant": index, "field": key})
            participant = Participant(**data)
            result.append(participant)
            if not participant.nome_completo.strip():
                issues.append({"participant": index, "field": "nome_completo"})
            if not validar_cpf(participant.cpf):
                issues.append({"participant": index, "field": "cpf"})
        if issues:
            raise ApiError("invalid_participants", "Confira os campos indicados e valores duplicados", 422, issues=issues)
        return result

    def generate(self, request):
        retry = self._request_retry("generate", request)
        if retry is not None:
            return retry
        profiles, participants, field_errors = self._prepare_fields(request)
        # "Gerar mesmo assim": campos do formulário podem ficar em branco ou fora do formato, só em perfis simples.
        relaxar = request.ignorar_pendencias and all(p.modo_fluxo == "formulario_simples" for p in profiles)
        if field_errors and not relaxar:
            raise ApiError("invalid_fields", "Confira os campos obrigatórios e seus formatos", 422, issues=field_errors)
        return self._generate_prepared(request, profiles, participants, relaxar)

    def _prepare_fields(self, request):
        profiles = self._profiles(request.profile_ids)
        self.compose(request)
        participants = self._participants(request.participants)
        combined = combinar_perfis(profiles).perfil
        allowed = {c.id for c in combined.campos_entrada} | {f"{c.id}_{parte}" for c in combined.campos_entrada
                                                              if c.tipo == "ENDERECO" for parte in PARTES_ENDERECO} | {"nome", "nome_completo", "cpf", "endereco", "data_assinatura", "local_assinatura"}
        if any(set(p.campos_dinamicos) - allowed for p in participants):
            raise ApiError("unknown_fields", "Há campos que não pertencem aos modelos selecionados", 422)
        participants, field_errors = preparar_participantes(participants, combined)
        for participant in participants:
            preencher_equivalencias(participant.campos_dinamicos)
        return profiles, participants, field_errors

    def preview(self, request):
        profiles, participants, errors = self._prepare_fields(request)
        fields = combinar_perfis(profiles).perfil.campos_entrada
        return {"values": [{f.id: p.obter_campo(f.id) for f in fields} for p in participants], "issues": errors}

    def _generate_prepared(self, request, profiles, participants, relaxar=False):
        from services.generator_service import validar_antes_de_gerar  # import tardio: pypdf/pikepdf só quando precisa
        output = self.selections.resolve(request.output_id, "directory")
        if len(participants) > max(profile.max_participantes for profile in profiles):
            raise ApiError("participant_limit", "Quantidade de participantes excede o modelo", 422)
        for profile in profiles:
            with contexto_log_api():
                # Mesma fatia que a geração usa (gerar_documentos_de_perfis).
                errors = validar_antes_de_gerar(participants[:max(1, profile.max_participantes)], profile, output, relaxar)
            if errors:
                raise ApiError("invalid_generation", "Confira campos obrigatórios, data e formulários do modelo", 422)
        forms = getattr(request, "forms_selecionados", None) or None

        metadata = {}
        def operation(folder, job, progress):
            from services.generator_service import gerar_documentos_de_perfis
            result = gerar_documentos_de_perfis(participants, profiles, folder,
                                               cancel_event=job.cancel_event, on_progress=progress,
                                               formularios_ativos=forms,
                                               manter_editavel=getattr(request, "manter_editavel", False))
            if result.avisos or not result.arquivos_gerados:
                # O motivo vai para a tela (ex.: Edge ausente ou com defeito), não só "falhou".
                raise ApiError("generation_failed", " ".join(result.avisos) or "Não foi possível gerar todos os formulários")
            metadata.update({path: {"origin": "generated", "participants": result.participantes_por_arquivo.get(path, [])}
                             for path in result.arquivos_gerados})
            return result.arquivos_gerados

        def guardar_dados():
            # Na pasta escolhida (a do cliente), nunca na "(gerados)", que é apagada depois.
            from services import historico
            config = config_manager.carregar_config()
            dados = historico.montar(profiles, request.participants)
            try:
                if config.get("salvar_arquivo_contracto", True):
                    historico.gravar_arquivo(output, nome_pasta_processo(participants).removeprefix("Contrato "), dados)
                if config.get("guardar_historico", True):
                    historico.registrar(dados, output)
                historico.guardar_rascunho(None)  # virou documento
            except OSError as exc:  # os documentos já estão na pasta: a cópia dos dados não derruba o trabalho
                obter_logger("historico").warning("Cópia dos dados não gravada (%s).", type(exc).__name__)

        if any(p.modo_fluxo == "contrato" for p in profiles):
            # Geração no modo Contrato é intermediária: PDFs brutos para revisão.
            return self._submit(request.output_id, operation, "generate", request, metadata,
                                folder_name=f"{nome_pasta_processo(participants)} (gerados)", apos=guardar_dados)
        return self._submit(request.output_id, operation, "generate", request, metadata, inline=True,
                            apos=guardar_dados)

    def process(self, request):
        retry = self._request_retry("process", request)
        if retry is not None:
            return retry
        participants = self._participants(request.participants)
        self.selections.resolve(request.output_id, "directory")
        if not request.file_ids and not request.attachments:
            raise ApiError("empty_job", "Selecione ao menos um documento", 422)
        kinds = [a.document_type for a in request.attachments]
        if len(kinds) != len(set(kinds)):
            raise ApiError("duplicate_types", "Não repita tipos de anexos", 422)
        ids = request.file_ids + [a.file_id for a in request.attachments]
        if len(ids) != len(set(ids)):
            raise ApiError("duplicate_files", "Não repita arquivos", 422)
        paths = [self.selections.resolve(key, "file") for key in ids]
        if any(p.suffix.lower() != ".pdf" for p in paths[:len(request.file_ids)]):
            raise ApiError("invalid_format", "Arquivos da geração devem ser PDF", 422)
        caps = capabilities()
        if request.format == "PDF/A-2b" and not caps["ghostscript"]:
            raise ApiError("ghostscript_unavailable", "Instale o Ghostscript para gerar PDF/A", 409)
        if any(p.suffix.lower() == ".rtf" for p in paths) and not caps["word"]:
            raise ApiError("word_unavailable", "Instale o Microsoft Word para converter RTF", 409)

        metadata = {}
        def operation(folder, job, progress):
            # O serviço legado remove PDFs de entrada após processar: copiar apenas
            # para a área privada do trabalho, preservando todos os originais.
            inputs = folder / "inputs"
            inputs.mkdir()
            generated = []
            for index, key in enumerate(request.file_ids):
                source = self.selections.resolve(key, "file")
                # Uma subpasta por arquivo: o nome final é o do documento, sem prefixo "1-".
                # shortcut: dois gerados com o mesmo nome falham como "incomplete_output"; a geração já
                # entrega nomes únicos, rever se a tela passar a aceitar PDFs gerados de pastas diferentes.
                target = inputs / str(index + 1) / source.name
                target.parent.mkdir()
                shutil.copy2(source, target)
                generated.append(target)
            attachments = {}
            for index, attachment in enumerate(request.attachments):
                source = self.selections.resolve(attachment.file_id, "file")
                target = inputs / f"attachment-{index}{source.suffix.lower()}"
                shutil.copy2(source, target)
                attachments[attachment.document_type] = target
            from services.stage2_service import executar_etapa2
            result = executar_etapa2(folder, participants, generated, attachments,
                                     formato_saida=request.format, cancel_event=job.cancel_event,
                                     on_progress=progress)
            if result.get("cancelado"):
                raise ProcessoCanceladoError()
            if not result["sucesso"] or len(result["resultado_lote"].convertidos) != len(ids):
                raise ApiError("processing_failed", "Não foi possível concluir o processamento")
            if not result["resultado_lote"].todos_sucesso:  # sem fallback silencioso para PDF comum
                raise ApiError("pdfa_not_validated", "O Ghostscript não confirmou o PDF/A de um dos documentos")
            shutil.rmtree(inputs)
            outputs = [r.caminho_saida for r in result["resultado_lote"].convertidos]
            # stage2 preserves order: generated files first, then ordered attachments.
            with self._lock:
                sources = [self._file_details.get(key, {"origin": "imported", "participants": []})
                           for key in request.file_ids]
            sources += [{"origin": "attachment", "participants": list(range(1, len(participants)+1))}
                        for _ in request.attachments]
            metadata.update(zip(outputs, sources))
            return outputs

        with self._lock:
            geradas = [p for p in (self.selections.resolve(k, "file") for k in request.file_ids
                                   if self._file_details.get(k, {}).get("origin") == "generated")
                       if p.parent.name.endswith(" (gerados)")]  # só a pasta intermediária do app

        def descartar_gerados():
            # Só os PDFs brutos que o app criou; rmdir não apaga pasta com outros arquivos.
            for arquivo in geradas:
                try:
                    arquivo.unlink(missing_ok=True)
                except OSError:
                    pass  # aberto num leitor de PDF: o trabalho já foi publicado e não pode virar "falhou"
            for pasta in {a.parent for a in geradas}:
                try:
                    pasta.rmdir()
                except OSError:
                    pass

        return self._submit(request.output_id, operation, "process", request, metadata,
                            processo=True, apos=descartar_gerados)

    def extract(self, request):
        """Sugestões de preenchimento lidas dos PDFs; nada é gravado e os valores não vão para log."""
        from services import leitura_formulario, pdf_extraction
        profiles = self._profiles(request.profile_ids)
        catalogo = carregar_perfis()
        combinado = combinar_perfis(profiles)
        if combinado.erros or combinado.perfil is None:
            raise ApiError("incompatible_profiles", "Modelos com campos incompatíveis", 409)
        regras = config_manager.normalizar_padroes_leitura(config_manager.carregar_config().get("padroes_leitura"))
        arquivos = []
        for key in request.file_ids:
            caminho = self.selections.resolve(key, "file")
            item = {"file_id": key, "nome": caminho.name, "paginas": 0, "erro": None, "participante": [], "compartilhado": []}
            try:
                leitura = pdf_extraction.ler_pdf(caminho, forcar_ocr=request.ocr)
                if not leitura.campos and not leitura.ocr:
                    try:  # PDF que o Contracto gerou: cada campo lido na posição dele no modelo
                        leitura.formulario = (leitura_formulario.reconhecer(caminho, catalogo)
                                              or leitura_formulario.ler_damp(leitura.paginas))
                    except Exception as exc:  # leitura extra: se falhar, sobra a leitura do texto (sem nome do arquivo no log)
                        obter_logger("leitura").warning("Reconhecimento de formulário falhou (%s).", type(exc).__name__)
                item.update(paginas=len(leitura.paginas),
                            participante=pdf_extraction.propor(leitura, combinado.perfil, "participante", regras),
                            compartilhado=pdf_extraction.propor(leitura, combinado.perfil, "compartilhado", regras))
                if not item["participante"] and not item["compartilhado"]:
                    obter_logger("leitura").warning(
                        "Leitura sem campos: %d página(s), %d campo(s) AcroForm, %d página(s) por OCR, formulário reconhecido=%s, %d modelo(s).",
                        len(leitura.paginas), len(leitura.campos), len(leitura.ocr), bool(leitura.formulario), len(profiles))
            except pdf_extraction.ExtracaoErro as exc:
                item["erro"] = str(exc)
                obter_logger("leitura").warning("Leitura falhou: %s (%s)", exc, type(exc.__cause__).__name__ if exc.__cause__ else "-")
            arquivos.append(item)
        return {"arquivos": arquivos}

    def intake(self, request):
        """Documentos do cliente: PDF segue como está e RTF/DOC/DOCX viram PDF (Word), numa pasta
        privada da sessão (apagada ao encerrar). Reusa a conversão: o resultado traz os `file_id`s dos PDFs."""
        from .models import ConvertInput
        with self._lock:
            if self._closed:
                raise ApiError("closed", "Sessão encerrada", 503)
            if self._intake_dir is None:
                self._intake_dir = Path(tempfile.mkdtemp(prefix="contracto-documentos-"))
            # Registro novo a cada leitura: a seleção expira em 1 h e a sessão dura mais que isso.
            intake_id = self.selections.register(self._intake_dir, "directory")
        return self.convert(ConvertInput(file_ids=request.file_ids, output_id=intake_id,
                                         format="PDF", request_id=request.request_id))

    def convert(self, request):
        """Conversão direta de arquivos (modo Conversão): sem perfis nem participantes.

        Rotas suportadas pelo motor local: office (RTF/DOC/DOCX via Word) → PDF,
        PDF → PDF (cópia normalizada) e qualquer entrada → PDF/A-2b (via Word
        e/ou Ghostscript). Saídas para DOC/DOCX/RTF não têm motor local e são
        rejeitadas de forma explícita — sem fallback silencioso.
        """
        from services.pdfa_converter import converter_e_validar
        from services.rtf_converter import converter_rtf_para_pdf

        def converter_para_pdfa(origem, destino, perfil):
            if not converter_e_validar(origem, destino, perfil).validado:  # sem fallback silencioso para PDF comum
                raise ApiError("pdfa_not_validated", "O Ghostscript não confirmou o PDF/A deste documento")
        retry = self._request_retry("convert", request)
        if retry is not None:
            return retry
        if len(request.file_ids) != len(set(request.file_ids)):
            raise ApiError("duplicate_files", "Não repita arquivos", 422)
        paths = [self.selections.resolve(key, "convert") for key in request.file_ids]
        extensoes = [p.suffix.lower() for p in paths]
        if any(e not in {".pdf", ".rtf", ".doc", ".docx"} for e in extensoes):
            raise ApiError("invalid_format", "Conversão aceita PDF, RTF, DOC e DOCX", 422)
        precisa_word = any(e in {".rtf", ".doc", ".docx"} for e in extensoes)
        caps = capabilities()
        if precisa_word and not caps["word"]:
            raise ApiError("word_unavailable", "Instale o Microsoft Word para converter RTF, DOC e DOCX", 409)
        if request.format == "PDF/A-2b" and not caps["ghostscript"]:
            raise ApiError("ghostscript_unavailable", "Instale o Ghostscript para gerar PDF/A", 409)
        if request.nomes_saida is not None and len(request.nomes_saida) != len(paths):
            raise ApiError("invalid_request", "Informe um nome de saída para cada arquivo", 422)

        metadata = {}
        formato = request.format
        nomes = request.nomes_saida or [""] * len(paths)

        def operation(folder, job, progress):
            saidas = []
            total = len(paths)
            for index, (key, origem) in enumerate(zip(request.file_ids, paths)):
                progress(index, total, origem.name)
                ext = origem.suffix.lower()
                base = nomes[index].strip() or origem.stem
                destino = folder / f"{base}.pdf"
                contador = 1
                while destino.exists():
                    contador += 1
                    destino = folder / f"{base} ({contador}).pdf"
                if ext == ".pdf" and formato == "PDF":
                    shutil.copy2(origem, destino)
                elif formato == "PDF/A-2b" and ext == ".pdf":
                    converter_para_pdfa(origem, destino, perfil="PDF/A-2b")
                else:
                    # Office → PDF via Word; → PDF/A encadeia Ghostscript.
                    meio = destino if formato == "PDF" else folder / f".tmp-{index}.pdf"
                    converter_rtf_para_pdf(origem, meio)
                    if formato == "PDF/A-2b":
                        converter_para_pdfa(meio, destino, perfil="PDF/A-2b")
                        meio.unlink(missing_ok=True)
                saidas.append(destino)
                metadata[destino] = {"origin": "imported", "participants": []}
            progress(total, total, "")
            return saidas

        return self._submit(request.output_id, operation, "convert", request, metadata, inline=True)

    @staticmethod
    def _fingerprint(kind, request):
        body = json.dumps(request.model_dump(exclude={"request_id"}), sort_keys=True, ensure_ascii=True)
        return hashlib.sha256((kind + body).encode()).hexdigest()

    def _request_retry(self, kind, request):
        with self._lock:
            if self._closed:
                raise ApiError("closed", "Sessão encerrada", 503)
            if request.request_id and request.request_id in self._requests:
                fingerprint, key = self._requests[request.request_id]
                if fingerprint != self._fingerprint(kind, request):
                    raise ApiError("request_conflict", "Identificador já usado por outro comando", 409)
                return self.snapshot(key)
        return None

    def _submit(self, output_id, operation, kind=None, request=None, metadata=None,
                folder_name=None, inline=False, processo=False, apos=None):
        with self._lock:
            if request is not None:
                retry = self._request_retry(kind, request)
                if retry is not None:
                    return retry
            if self._closed:
                raise ApiError("closed", "Sessão encerrada", 503)
            # Trabalhos terminados não servem mais (as seleções de saída expiram); abre vaga pelos mais antigos.
            for old in [k for k, s in self._states.items() if s.status in {"completed", "failed", "cancelled"}]:
                if len(self._states) < self.max_jobs:
                    break
                for file_id in self._states.pop(old).file_ids:
                    self._file_details.pop(file_id, None)
                self._outputs.pop(old, None)
                self._requests = {r: v for r, v in self._requests.items() if v[1] != old}
            if len(self._states) >= self.max_jobs:
                raise ApiError("job_limit", "Limite de trabalhos da sessão; reinicie o aplicativo", 429)
            key = secrets.token_hex(16)
            self._states[key] = JobState(job_id=key, status="queued")
            if request is not None and request.request_id:
                self._requests[request.request_id] = (self._fingerprint(kind, request), key)

            def task(job):
                staging = published = None
                registered = []
                terminal = None
                failure = None
                state = self._states[key]
                try:
                    with contexto_log_api():
                        with self._lock:
                            self._check_cancel(job)
                            state.status = "running"
                        output = self.selections.resolve(output_id, "directory")
                        staging = Path(tempfile.mkdtemp(prefix=".contracto-", dir=output))

                        def progress(index, total, _private_name):
                            with self._lock:
                                state.completed, state.total = index, total

                        files = operation(staging, job, progress)
                        if not files or len(set(files)) != len(files):
                            raise ApiError("incomplete_output", "Os documentos não produziram saídas distintas")
                        relative = [p.relative_to(staging) for p in files]
                        with self._lock:
                            self._check_cancel(job)
                            dest_dir = self.selections.resolve(output_id, "directory")
                            publish_dir = dest_dir
                            if inline or processo:
                                # Simples/Conversão: arquivos direto na pasta escolhida.
                                # Contrato (etapa final): em PDF-A/ dentro dela, sem pasta
                                # extra com o nome do cliente (a escolhida já é a dele).
                                publish_dir = criar_estrutura_pastas(dest_dir) if processo else dest_dir
                                finales = _mover_inline(publish_dir, files)
                                shutil.rmtree(staging)
                                published, staging = None, None
                            else:
                                # Contrato: subpasta com nome legível; staging
                                # privado garante publicação atômica no sucesso.
                                destination = _destino_unico(dest_dir, folder_name or f"Contracto-{key}")
                                staging.rename(destination)
                                published, staging = destination, None
                                finales = [destination / name for name in relative]
                                publish_dir = destination
                            results = []
                            for source, path in zip(files, finales):
                                if path.suffix.lower() not in {".pdf", ".rtf"}:
                                    continue  # HTML editável e a logo dele: ficam na pasta, fora da lista de PDFs
                                file_id = self.selections.register(path, "file")
                                registered.append(file_id)
                                detail = (metadata or {}).get(source, {"origin": "imported", "participants": []})
                                self._file_details[file_id] = {"origin": detail["origin"], "participants": list(detail["participants"])}
                                results.append(FileResult(file_id=file_id, name=path.name,
                                                          size_bytes=path.stat().st_size,
                                                          **self._file_details[file_id]))
                            state.file_ids = registered
                            state.files = results
                            self._outputs[key] = self.selections.register(publish_dir, "directory")
                            state.status = "completed"
                            state.completed = state.total = len(files)
                            published = None  # Saída concluída pertence ao usuário.
                            if apos:
                                apos()
                except ProcessoCanceladoError:
                    terminal = "cancelled"
                except Exception as exc:
                    terminal = "cancelled" if job.cancel_event.is_set() else "failed"
                    if terminal == "failed":
                        failure = _falha(exc)
                finally:
                    if published:
                        self.selections.revoke(registered)
                    for folder in (staging, published):
                        if folder:
                            # Pasta criada por este trabalho; nunca a pasta selecionada.
                            try:
                                shutil.rmtree(folder)
                            except OSError:
                                terminal = "failed"
                                failure = Error(code="cleanup_failed", message="Não foi possível limpar os temporários; verifique a pasta selecionada")
                    if terminal:
                        with self._lock:
                            state.status, state.error = terminal, failure
                            state.file_ids = []
                            state.files = []
                            for file_id in registered:
                                self._file_details.pop(file_id, None)
                            self._outputs.pop(key, None)

            try:
                self.queue.adicionar_tarefa(task, key)
            except Exception:
                del self._states[key]
                if request is not None and request.request_id:
                    self._requests.pop(request.request_id, None)
                raise
            return self.snapshot(key)

    def _check_cancel(self, job):
        if self._closed or job.cancel_event.is_set():
            raise ProcessoCanceladoError()

    def snapshot(self, key):
        with self._lock:
            if key not in self._states:
                raise ApiError("job_not_found", "Trabalho não encontrado", 404)
            return self._states[key].model_copy(deep=True)

    def list_jobs(self):
        with self._lock:
            return [s.model_copy(deep=True) for s in self._states.values()]

    def cancel(self, key):
        with self._lock:
            state = self.snapshot(key)
            if state.status in {"queued", "running", "cancelling"}:
                self.queue.cancelar_job(key)
                self._states[key].status = "cancelled" if state.status == "queued" else "cancelling"
            return self.snapshot(key)

    def result_directory(self, key):
        """Só uma saída concluída pode ser aberta pelo shell, por ID de job."""
        with self._lock:
            if self.snapshot(key).status != "completed" or key not in self._outputs:
                raise ApiError("result_unavailable", "Resultado ainda não disponível", 409)
            return self.selections.resolve(self._outputs[key], "directory")

    def read_file(self, key, limite_bytes=20 * 1024 * 1024):
        """Lê um PDF de seleção válida para pré-visualização (sem caminho)."""
        try:
            path = self.selections.resolve(key, "file")
        except SelectionError:
            raise ApiError("file_not_found", "Arquivo não encontrado", 404) from None
        if path.suffix.lower() != ".pdf":
            raise ApiError("unsupported_preview", "Pré-visualização só para PDF", 415)
        try:
            if path.stat().st_size > limite_bytes:
                raise ApiError("file_too_large", "Arquivo grande demais para visualizar", 413)
            return path.read_bytes()
        except OSError:
            raise ApiError("file_not_found", "Arquivo não encontrado", 404) from None

    def close(self):
        with self._lock:
            self._closed = True
        complete = self.queue.encerrar()
        self.selections.close()
        if self._intake_dir is not None:
            shutil.rmtree(self._intake_dir, ignore_errors=True)
        if not complete:
            raise RuntimeError("Operação local ainda está encerrando")
        with self._lock:
            for state in self._states.values():
                if state.status in {"queued", "running", "cancelling"}:
                    state.status = "cancelled"
            self.profiles.clear()
            self._file_details.clear()
