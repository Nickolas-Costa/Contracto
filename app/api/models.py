"""DTOs limitados e sem caminhos de filesystem fornecidos pelo cliente."""
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Id = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{32}$")]
Text = Annotated[str, StringConstraints(max_length=4000)]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class ParticipantInput(Model):
    nome_completo: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    cpf: Annotated[str, StringConstraints(min_length=11, max_length=18)]
    endereco: Text = ""
    data_assinatura: Annotated[str, StringConstraints(max_length=10)] = ""
    local_assinatura: Annotated[str, StringConstraints(max_length=200)] = ""
    campos_dinamicos: dict[Annotated[str, StringConstraints(max_length=100)], Text | bool | int | float] = Field(default_factory=dict, max_length=200)


class ComposeInput(Model):
    profile_ids: list[Id] = Field(min_length=1, max_length=20)


class TemplateInput(Model):
    """Arquivo de um perfil: uma versão que acompanha o app (`version`) ou um arquivo escolhido (`file_id`)."""
    version: Annotated[str, StringConstraints(pattern=r"^modelo_\d{2,3}$")] | None = None
    file_id: Id | None = None


class EmptyInput(Model):
    pass


class PreviewInput(ComposeInput):
    participants: list[ParticipantInput] = Field(min_length=1, max_length=4)


class GenerateInput(PreviewInput):
    request_id: Id | None = None
    output_id: Id
    forms_selecionados: list[Annotated[str, StringConstraints(min_length=1, max_length=200)]] | None = Field(default=None, max_length=50)
    # "Gerar mesmo assim": só perfis simples; nome, CPF, data, local e pasta continuam obrigatórios.
    ignorar_pendencias: bool = False
    manter_editavel: bool = False  # padrão: PDF achatado, sem campos alteráveis


class Attachment(Model):
    file_id: Id
    # Chave do documento extra (nome_padrao do perfil, ex. "CONTRATO",
    # "PLANILHA DE EVOLUCAO") ou categoria legada (ANEXO/COMPROVANTE/...).
    document_type: Annotated[str, StringConstraints(pattern=r"^[\w \-.À-ÿ]{1,60}$")]


class ProcessInput(Model):
    request_id: Id | None = None
    participants: list[ParticipantInput] = Field(min_length=1, max_length=4)
    output_id: Id
    file_ids: list[Id] = Field(default_factory=list, max_length=100)
    attachments: list[Attachment] = Field(default_factory=list, max_length=100)
    format: Literal["PDF", "PDF/A-2b"] = "PDF"


class ConvertInput(Model):
    """Conversão direta de arquivos (modo Conversão): sem perfis nem participantes."""
    request_id: Id | None = None
    file_ids: list[Id] = Field(min_length=1, max_length=20)
    output_id: Id
    format: Literal["PDF", "PDF/A-2b"] = "PDF"
    # Um nome por arquivo, na ordem de file_ids; vazio mantém o nome original.
    nomes_saida: list[Annotated[str, StringConstraints(pattern=r"^[\w\-. ]{0,100}$")]] | None = Field(default=None, max_length=20)


class IntakeInput(Model):
    """Documentos do cliente (Simples/Contrato): vira tudo PDF numa área privada da sessão."""
    request_id: Id | None = None
    file_ids: list[Id] = Field(min_length=1, max_length=20)


class ExtractInput(Model):
    """Leitura de documentos do cliente (PDFs já preparados pelo intake) contra os campos dos perfis."""
    file_ids: list[Id] = Field(min_length=1, max_length=5)
    profile_ids: list[Id] = Field(min_length=1, max_length=20)
    ocr: bool = False  # pedido pelo usuário: todas as páginas pelo OCR, mesmo as que têm texto


class Error(Model):
    code: str
    message: str


class FileResult(Model):
    file_id: Id
    name: str
    size_bytes: int
    origin: Literal["generated", "attachment", "imported"]
    participants: list[int] = Field(default_factory=list)


class JobState(Model):
    job_id: Id
    status: Literal["queued", "running", "cancelling", "cancelled", "completed", "failed"]
    completed: int = 0
    total: int = 0
    file_ids: list[Id] = Field(default_factory=list)
    files: list[FileResult] = Field(default_factory=list)
    error: Error | None = None
