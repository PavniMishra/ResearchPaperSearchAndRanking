from typing import Annotated
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from urllib.parse import urlsplit

PaperId = Annotated[str, StringConstraints(min_length=1, max_length=350, pattern=r"^(W[0-9]+|crossref:10\.[0-9]{4,9}/\S+)$")]
Label = Annotated[str, StringConstraints(max_length=300)]

class Paper(BaseModel):
    """Normalized metadata shared by the existing search adapters."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: PaperId
    title: Annotated[str, StringConstraints(min_length=1, max_length=600)]
    authors: list[Label] = Field(max_length=30)
    authorCount: int = Field(ge=0)
    year: int = Field(ge=1000, le=2100)
    venue: Label = ""
    doi: str | None = Field(default=None, max_length=512)
    url: str = Field(max_length=2048)
    openAccess: bool = False
    oaUrl: str | None = Field(default=None, max_length=2048)
    citations: int = Field(default=0, ge=0)
    topics: list[Label] = Field(default_factory=list, max_length=30)
    type: Label = ""
    groups: list[Label] = Field(default_factory=list, max_length=30)
    source: Label | None = None

    @field_validator("url", "oaUrl", "doi")
    @classmethod
    def https_only(cls, value):
        if value is not None:
            try:
                url = urlsplit(value)
                if url.scheme != "https" or not url.hostname or url.username or url.password:
                    raise ValueError()
            except ValueError:
                raise ValueError("Expected an HTTPS URL without credentials")
        return value
