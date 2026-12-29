from functools import lru_cache #Save in the memory like RAM for faster cache
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file='.env', extra='ignore')
    # NVIDIA NIM (LLM)
    nvidia_api_key: str = ''
    nim_model: str = ''
    nim_base_url: str = 'https://integrate.api.nvidia.com/v1'
    # Google Gemini (Embeddings)
    gemini_api_key: str = ''
    embed_model: str = 'gemini-embedding-2'
    embed_dim: int = 1024
    # Azure Blob Storage
    azure_storage_account_name: str = ''
    azure_storage_account_key: str = ''
    azure_storage_container_name: str = 'uploads'
    # Database
    database_url: str = ''
    # Pinecone
    pinecone_api_key: str = ''
    pinecone_index_name: str = ''
    pinecone_index_host: str = ''
    pinecone_cloud: str = ''
    pinecone_region: str = ''
    pinecone_ready_timeout: int = 180
    # App limits & behavior
    max_upload_bytes: int = 10485760
    min_relevance: float = 0.25
    hitl_enabled: bool = True
    memory_turns: int = 6
    chunk_size: int = 1200
    chunk_overlap: int = 180

@lru_cache
def settings() -> Settings:
    return Settings()