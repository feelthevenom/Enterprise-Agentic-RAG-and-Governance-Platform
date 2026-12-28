
import os
from dotenv import load_dotenv
from google import genai
from google.genai import types
from openai import OpenAI

load_dotenv()

# Test 1: Google Gemini Embeddings
embed_model = os.getenv("EMBED_MODEL")
embed_dim = int(os.getenv("EMBED_DIM", "1024"))

genai_client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

embedding_response = genai_client.models.embed_content(
    model=embed_model,
    contents="Hello Enterprise Agentic RAG",
    config=types.EmbedContentConfig(output_dimensionality=embed_dim),
)

embedding = embedding_response.embeddings[0].values
print("Embedding model:", embed_model)
print("Embedding dimension:", len(embedding))

# Test 2: NVIDIA NIM Chat Completion
nim_model = os.getenv("NIM_MODEL")

nim_client = OpenAI(
    base_url=os.getenv("NIM_BASE_URL"),
    api_key=os.getenv("NVIDIA_API_KEY"),
)

chat_response = nim_client.chat.completions.create(
    model=nim_model,
    messages=[
        {"role": "user", "content": "Explain RAG in one sentence."}
    ],
    max_tokens=1024,
)

choice = chat_response.choices[0]
content = choice.message.content
print("NIM model:", nim_model)
print("Finish reason:", choice.finish_reason)
print("NIM Response:", content if content is not None else f"[no content; reasoning_content={getattr(choice.message, 'reasoning_content', None)}]")
