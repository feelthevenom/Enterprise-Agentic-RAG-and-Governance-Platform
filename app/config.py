from functools import lru_cache #Save in the memory like RAM for faster cache
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file= '.env', extra= 'ignore')
    azure_region: str = ''
    azure_access_key_id: str = ''
    azure_secret_access_key: str = ''
    database_url: str = ''
    embed_model: str = ''
    gemmini_api: str = ''
    llm_model: str = ''
    embed_dim: int = 1024
    max_upload_bytes: int = 10485760
    pinecone_api_key: str = ''
    pinecone_index_name: str = ''
    pinecone_cloud: str = ''
    pinecone_region: str = ''
    pinecone_ready_timeout: int = 180
    min_relevance: float = 0.25
    hitl_enabled: bool = True
    memory_turns: int = 6

@lru_cache
def settings() -> Settings:
    return Settings()