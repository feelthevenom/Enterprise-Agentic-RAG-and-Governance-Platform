import io
import logging
from pathlib import Path
from docx import Document
from pypdf import PdfReader
from app.config import settings
from app.db import audit, connection
from app.observability import initialize, trace
from app.providers import container_client, embed
from app.vector import upsert

initialize()

logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
log = logging.getLogger('atlas.worker')


def parse(blob: bytes, suffix: str):
    if suffix == '.pdf':
        reader = PdfReader(io.BytesIO(blob))
        return [(i + 1, page.extract_text() or '') for i, page in enumerate(reader.pages)]
    if suffix == '.docx':
        doc = Document(io.BytesIO(blob))
        return [(1, '\n'.join(p.text for p in doc.paragraphs))]
    return [(1, blob.decode('utf-8'))]


def chunks(text: str, size: int, overlap: int):
    text = ' '.join(text.split())
    pos = 0
    while pos < len(text):
        yield text[pos:pos + size]
        if pos + size >= len(text):
            break
        pos += size - overlap


@trace("process_blob_key")
def process_blob_key(key: str):
    s = settings()
    with connection() as conn:
        doc = conn.execute('SELECT * FROM documents WHERE blob_key=%s FOR UPDATE', (key,)).fetchone()
        if not doc or doc['status'] == 'ready':
            return
        if doc['status'] not in ('pending', 'failed'):
            return
        conn.execute("UPDATE documents SET status='processing' WHERE id=%s", (doc['id'],))

    try:
        blob_client = container_client().get_blob_client(key)
        props = blob_client.get_blob_properties()
        if props.size > s.max_upload_bytes:
            raise ValueError('Upload too large')

        blob = blob_client.download_blob(max_concurrency=1).readall()
        if len(blob) > s.max_upload_bytes:
            raise ValueError('Upload too large')

        suffix = Path(key).suffix.lower()
        if suffix == '.pdf' and not blob.startswith(b'%PDF'):
            raise ValueError('Invalid PDF')

        pages = parse(blob, suffix)
        parts = [(page, part) for page, text in pages for part in chunks(text,s.chunk_size, s.chunk_overlap)]
        if not parts:
            raise ValueError('No extractable text; scanned PDFs need OCR')

        vectors = [
            {
                'id': f'{doc["id"]}:{doc["current_version"]}:{i}',
                'values': embed(part, title=doc['title']),
                'metadata': {
                    'document_id': str(doc['id']),
                    'title': doc['title'],
                    'page': page,
                    'text': part,
                    'owner_sub': doc['owner_sub'],
                    'allowed_groups': doc['allowed_groups'],
                },
            }
            for i, (page, part) in enumerate(parts)
        ]

        # Keep batches small; Pinecone metadata must fit the index's limits.
        for i in range(0, len(vectors), 50):
            upsert(doc['tenant_id'], vectors[i:i + 50])

        with connection() as conn:
            conn.execute("UPDATE documents SET status='ready' WHERE id=%s", (doc['id'],))
            audit(
                conn,
                doc['owner_sub'],
                doc['tenant_id'],
                'ingest_ready',
                {'document_id': str(doc['id']), 'chunks': len(parts)},
            )
        log.info('Ingested document %s chunks=%d', doc['id'], len(parts))
    except Exception:
        log.exception('Ingestion failed for blob key %s', key)
        with connection() as conn:
            conn.execute("UPDATE documents SET status='failed' WHERE id=%s", (doc['id'],))
        raise
