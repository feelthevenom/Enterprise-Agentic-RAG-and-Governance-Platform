import json
import logging
import re
import uuid
from pathlib import Path
from fastapi import FastAPI, Depends, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from app.observability import initialize

from app.providers import delete_blob, generate_upload_sas_url, stream_answer
from app.demo_context import Principal, principal
from app.config import settings
from app.db import connection, audit
from app.graph import format_evidence, retrieve_passages
from app.rag import chat
from app.guardrails import check_input, check_output, classify_input, contains_sensitive_output
from app.memory import history, save_turn, list_messages
from app.vector import delete_documents
from worker.ingest import process_blob_key

initialize()

log=logging.getLogger(__name__)
BLOCKED_OUTPUT='The response was blocked by the sensitive-data output guardrail.'
NO_EVIDENCE_OUTPUT='I could not find supporting evidence in documents you are authorized to access.'
APPROVAL_TRIGGER_PATTERN=re.compile(
    r'\b(?:delete|remove|clear|wipe|purge|reset|drop|export|send\s+to|update\s+policy)\b',
    re.I,
)
DELETE_ACTION_PATTERN=re.compile(r'\b(?:delete|remove|clear|wipe|purge|reset|drop)\b',re.I)
WIPE_KNOWLEDGE_BASE_PATTERN=re.compile(
    r'\b(?:delete|remove|clear|wipe|purge|reset|drop)\s+'
    r'(?:(?:the|my|our|this|that|entire|whole|all|of|from)\s+)*'
    r'(?:knowledge\s*base|knowledge|documents?|docs?|files?|everything|workspace)\b',
    re.I,
)
DOCUMENT_TITLE_STOPWORDS=frozenset({
    'the','and','for','with','from','into','onto','this','that','these','those','our',
    'your','all','any','are','was','were','has','have','had','not','but','you','can',
    'will','would','could','should','please','about',
    'document','documents','doc','docs','file','files','pdf','docx','txt','md',
    'knowledge','base','information','data','content','contents','uploaded','upload',
    'delete','remove','clear','wipe','purge','reset','drop','export','send','update',
    'report','reports','version','final','copy','extract','extracted','page','pages',
})

BASE=Path(__file__).resolve().parent
FRONTEND_DIST=(BASE.parent/'frontend'/'dist').resolve()


def _exclude_from_telemetry(scope) -> bool:
    path=scope.get('path','')
    return path in ('/health','/health/ready') or path.startswith('/health/')


# FastAPI 0.169+ emits native OpenTelemetry spans whenever a global tracer
# provider is configured (for example by Rius). Skip health probes so they do
# not flood the trace list, while keeping API route traces intact.
app=FastAPI(
    title='Atlas Enterprise RAG',
    docs_url='/api/docs',
    telemetry={'exclude':_exclude_from_telemetry},
)
if (FRONTEND_DIST/'assets').is_dir():
    app.mount('/assets',StaticFiles(directory=FRONTEND_DIST/'assets'),name='assets')

class Upload(BaseModel):
    filename:str=Field(min_length=1,max_length=180)

class Ask(BaseModel):
    question:str=Field(min_length=3,max_length=2000)
    conversation_id:uuid.UUID|None=None

class Feedback(BaseModel):
    document_id:str|None=None
    rating:int=Field(ge=-1,le=1)
    note:str=Field(default='',max_length=500)


def _sse(event:str,data:dict) -> str:
    return f'event: {event}\ndata: {json.dumps(data,ensure_ascii=False,default=str)}\n\n'


def _event_stream(generator):
    return StreamingResponse(
        generator,
        media_type='text/event-stream',
        headers={
            'Cache-Control':'no-cache, no-transform',
            'X-Accel-Buffering':'no',
        },
    )


def _needs_approval(question:str) -> bool:
    return settings().hitl_enabled and bool(APPROVAL_TRIGGER_PATTERN.search(question))


def _title_tokens(title:str) -> set[str]:
    tokens=re.findall(r'[a-z0-9]+',Path(title).stem.lower())
    return {token for token in tokens if len(token)>=3 and token not in DOCUMENT_TITLE_STOPWORDS}


def _resolve_delete_targets(conn,tenant:str,question:str):
    rows=conn.execute(
        'SELECT id,title,blob_key FROM documents WHERE tenant_id=%s ORDER BY created_at',
        (tenant,),
    ).fetchall()
    question_tokens=set(re.findall(r'[a-z0-9]+',question.lower()))
    matched=[row for row in rows if _title_tokens(row['title']) & question_tokens]
    if matched:
        return 'documents',matched
    if WIPE_KNOWLEDGE_BASE_PATTERN.search(question):
        return 'knowledge_base',rows
    return None,[]


def _execute_approved_delete(conn,tenant:str,question:str) -> dict:
    """Execute an approved delete/remove request against Pinecone, Blob, and Postgres."""
    if not DELETE_ACTION_PATTERN.search(question):
        return {
            'executed':False,
            'action':'none',
            'documents_deleted':0,
            'document_ids':[],
            'message':'Request approved, but no automatic action is implemented for this request type.',
        }

    scope,targets=_resolve_delete_targets(conn,tenant,question)
    if scope is None:
        return {
            'executed':False,
            'action':'none',
            'documents_deleted':0,
            'document_ids':[],
            'message':'Request approved, but no matching document or knowledge-base delete target was found.',
        }

    document_ids=[str(row['id']) for row in targets]
    if scope=='knowledge_base':
        delete_documents(tenant)
    elif document_ids:
        delete_documents(tenant,document_ids)

    blob_errors=[]
    for index,row in enumerate(targets):
        blob_key=row.get('blob_key')
        if not blob_key:
            continue
        try:
            delete_blob(blob_key)
        except Exception:
            log.exception('Could not delete blob %s for document %s',blob_key,row['id'])
            blob_errors.append(document_ids[index])

    for row in targets:
        conn.execute('DELETE FROM documents WHERE tenant_id=%s AND id=%s',(tenant,row['id']))

    if scope=='knowledge_base':
        if targets:
            message=f'Removed {len(targets)} document(s) and cleared the knowledge base.'
        else:
            message='The knowledge base was cleared (it was already empty).'
    else:
        labels=', '.join(row['title'] for row in targets)
        message=f'Removed {len(targets)} document(s) from the knowledge base: {labels}.'
    if blob_errors:
        message+=f' Warning: {len(blob_errors)} stored file(s) could not be deleted.'

    return {
        'executed':True,
        'action':scope,
        'documents_deleted':len(targets),
        'document_ids':document_ids,
        'blob_errors':blob_errors,
        'message':message,
    }


def _save_turn_safely(tenant:str,conversation_id:uuid.UUID,question:str,answer:str):
    try:
        save_turn(tenant,conversation_id,question,answer)
    except Exception:
        log.exception('Could not persist conversation turn for %s',conversation_id)


def _audit_safely(subject:str,tenant:str,action:str,detail:dict):
    try:
        with connection() as conn:
            audit(conn,subject,tenant,action,detail)
    except Exception:
        log.exception('Could not record audit event %s',action)


@app.get('/health')
def live(): return {'status':'alive'}



@app.get('/health/ready')
def ready():
    try:
        with connection() as conn: conn.execute('SELECT 1').fetchone()
        return {'status':'ready'}
    except Exception as exc:
        raise HTTPException(503,'Database unavailable') from exc



@app.post('/api/documents/uploads')
def create_upload(body:Upload,p:Principal=Depends(principal)):
    suffix=Path(body.filename).suffix.lower()
    if suffix not in {'.pdf','.docx','.txt','.md'}:
        raise HTTPException(400,'Allowed types: PDF, DOCX, TXT, MD')
    doc_id=str(uuid.uuid4())
    key=f'tenants/{p.tenant}/incoming/{doc_id}/v1{suffix}'
    with connection() as conn:
        conn.execute('''INSERT INTO documents(id,tenant_id,title,owner_sub,allowed_groups,blob_key,status,current_version)
                        VALUES (%s,%s,%s,%s,%s,%s,'pending',1)''',
                        (doc_id,p.tenant,body.filename,p.subject,["workspace"],key))
        audit(conn,p.subject,p.tenant,'upload_requested',{'document_id':doc_id})
    # Browser PUTs directly to Azure Blob Storage using a short-lived SAS URL;
    # a separate completion request triggers synchronous ingestion.
    url=generate_upload_sas_url(key,expires_in_seconds=300)
    return {
        'document_id':doc_id,
        'upload_url':url,
        'headers':{
            'x-ms-blob-type':'BlockBlob',
            'Content-Type':'application/octet-stream',
        },
    }


class CompleteUpload(BaseModel):
    document_id:uuid.UUID

@app.post('/api/documents/complete')
def complete_upload(body:CompleteUpload,p:Principal=Depends(principal)):
    with connection() as conn:
        row=conn.execute("""SELECT blob_key,status FROM documents WHERE id=%s AND tenant_id=%s""",
                         (body.document_id,p.tenant)).fetchone()
    if not row: raise HTTPException(404,'Document not found')
    if row['status']=='ready': return {'status':'ready'}
    if row['status']=='processing': raise HTTPException(409,'Already processing')
    try:
        process_blob_key(row['blob_key'])
    except Exception as exc:
        raise HTTPException(502,'Ingestion failed. Check server logs and document status.') from exc
    return {'status':'ready'}



@app.get('/api/documents')
def documents(p:Principal=Depends(principal)):
    with connection() as conn:
        rows=conn.execute('''SELECT id,title,status,current_version,created_at,allowed_groups FROM documents
            WHERE tenant_id=%s AND (allowed_groups && %s::text[] OR owner_sub=%s)
            ORDER BY created_at DESC LIMIT 100''',(p.tenant,list(p.groups),p.subject)).fetchall()
    return {'documents':rows}




@app.post('/api/chat')
def ask(body:Ask,p:Principal=Depends(principal)):
    reason=classify_input(body.question)
    if reason:
        with connection() as conn:
            audit(conn,p.subject,p.tenant,'guardrail_input_blocked',{'reason':reason})
        raise HTTPException(400,f'Input guardrail blocked this request ({reason}).')
    if _needs_approval(body.question):
        with connection() as conn:
            row=conn.execute('INSERT INTO approvals(tenant_id,requester,question,status) VALUES (%s,%s,%s,%s) RETURNING id',(p.tenant,p.subject,body.question,'pending')).fetchone()
            audit(conn,p.subject,p.tenant,'approval_requested',{'id':str(row['id'])})
        return {'answer':'This request requires administrator approval before any action. Open the Approvals tab to review it.','sources':[],'status':'pending_approval','approval_id':str(row['id'])}
    conversation_id=body.conversation_id or uuid.uuid4()
    prior=history(p.tenant,conversation_id)
    result=chat(p,body.question,prior)
    save_turn(p.tenant,conversation_id,body.question,result['answer'])
    if result.get('answer')==BLOCKED_OUTPUT:
        with connection() as conn:
            audit(conn,p.subject,p.tenant,'guardrail_output_blocked',{'conversation_id':str(conversation_id)})
        result['status']='guardrail_blocked'
        result['sources']=[]
    return {**result,'conversation_id':str(conversation_id)}


@app.post('/api/chat/stream')
def ask_stream(body:Ask,p:Principal=Depends(principal)):
    # Input guardrail and approval routing happen before the SSE stream starts so
    # clients still receive normal HTTP/JSON errors for blocked input.
    reason=classify_input(body.question)
    if reason:
        with connection() as conn:
            audit(conn,p.subject,p.tenant,'guardrail_input_blocked',{'reason':reason})
        raise HTTPException(400,f'Input guardrail blocked this request ({reason}).')

    if _needs_approval(body.question):
        with connection() as conn:
            row=conn.execute('INSERT INTO approvals(tenant_id,requester,question,status) VALUES (%s,%s,%s,%s) RETURNING id',(p.tenant,p.subject,body.question,'pending')).fetchone()
            audit(conn,p.subject,p.tenant,'approval_requested',{'id':str(row['id'])})
        approval_id=str(row['id'])
        approval_answer='This request requires administrator approval before any action. Open the Approvals tab to review it.'
        def approval_events():
            yield _sse('meta',{'sources':[],'status':'pending_approval'})
            yield _sse('done',{'answer':approval_answer,'sources':[],'status':'pending_approval','approval_id':approval_id})
        return _event_stream(approval_events())

    conversation_id=body.conversation_id or uuid.uuid4()
    prior=history(p.tenant,conversation_id)
    passages,sources=retrieve_passages(p,body.question,prior)
    evidence=format_evidence(passages)

    def answer_events():
        yield _sse('meta',{
            'conversation_id':str(conversation_id),
            'sources':sources if passages else [],
            'status':'streaming' if passages else 'no_evidence',
        })

        if not passages:
            _save_turn_safely(p.tenant,conversation_id,body.question,NO_EVIDENCE_OUTPUT)
            yield _sse('done',{
                'answer':NO_EVIDENCE_OUTPUT,
                'sources':[],
                'status':'no_evidence',
                'conversation_id':str(conversation_id),
            })
            return

        parts=[]
        try:
            for chunk in stream_answer(body.question,evidence,prior):
                if not chunk:
                    continue
                parts.append(chunk)
                # Stop streaming immediately if a sensitive pattern appears.
                if contains_sensitive_output(''.join(parts)):
                    break
                yield _sse('delta',{'text':chunk})
        except Exception:
            log.exception('Streaming answer failed for conversation %s',conversation_id)
            yield _sse('error',{'detail':'The answer stream was interrupted. Please try again.'})
            return

        final=check_output(''.join(parts).strip())
        final_sources=sources
        status='answered'
        if final==BLOCKED_OUTPUT:
            status='guardrail_blocked'
            final_sources=[]
            _audit_safely(p.subject,p.tenant,'guardrail_output_blocked',{'conversation_id':str(conversation_id)})
            yield _sse('replace',{'answer':final,'sources':[],'status':status})

        _save_turn_safely(p.tenant,conversation_id,body.question,final)
        yield _sse('done',{
            'answer':final,
            'sources':final_sources,
            'status':status,
            'conversation_id':str(conversation_id),
        })

    return _event_stream(answer_events())

@app.get('/api/conversations/{conversation_id}/messages')
def conversation_messages(conversation_id:uuid.UUID,p:Principal=Depends(principal)):
    return {'conversation_id':str(conversation_id),'messages':list_messages(p.tenant,conversation_id)}

@app.post('/api/feedback')
def feedback(body:Feedback,p:Principal=Depends(principal)):
    with connection() as conn:
        conn.execute('INSERT INTO feedback(tenant_id,actor,rating,note) VALUES (%s,%s,%s,%s)',
                     (p.tenant,p.subject,body.rating,body.note))
    return {'saved':True}

@app.get('/api/admin/metrics')
def metrics(p:Principal=Depends(principal)):
    with connection() as conn:
        docs=conn.execute('SELECT status,count(*) AS total FROM documents WHERE tenant_id=%s GROUP BY status',(p.tenant,)).fetchall()
        fb=conn.execute('SELECT rating,count(*) AS total FROM feedback WHERE tenant_id=%s GROUP BY rating',(p.tenant,)).fetchall()
    return {'documents':docs,'feedback':fb}




class ApprovalDecision(BaseModel):
    approve:bool
    
@app.get('/api/approvals')
def list_approvals(p:Principal=Depends(principal)):
    if not p.admin: raise HTTPException(403,'Admin only')
    with connection() as conn:
        rows=conn.execute("SELECT id,requester,question,status,reviewer,created_at,reviewed_at FROM approvals WHERE tenant_id=%s ORDER BY created_at DESC LIMIT 100",(p.tenant,)).fetchall()
    return {'approvals':rows}

@app.post('/api/approvals/{approval_id}/decision')
def decide(approval_id:uuid.UUID,body:ApprovalDecision,p:Principal=Depends(principal)):
    if not p.admin: raise HTTPException(403,'Admin only')
    with connection() as conn:
        with conn.transaction():
            approval=conn.execute(
                "SELECT id,question FROM approvals WHERE id=%s AND tenant_id=%s AND status='pending' FOR UPDATE",
                (approval_id,p.tenant),
            ).fetchone()
            if not approval:
                raise HTTPException(404,'Pending approval not found')

            if not body.approve:
                conn.execute(
                    "UPDATE approvals SET status='rejected',reviewer=%s,reviewed_at=now() WHERE id=%s",
                    (p.subject,approval_id),
                )
                audit(conn,p.subject,p.tenant,'approval_decided',{'id':str(approval_id),'approved':False})
                return {'status':'rejected','executed':False,'message':'Request rejected. No changes were made.'}

            try:
                execution=_execute_approved_delete(conn,p.tenant,approval['question'])
            except Exception as exc:
                log.exception('Approved action failed for approval %s',approval_id)
                raise HTTPException(
                    502,
                    'Approval execution failed. The request is still pending; check server logs and try again.',
                ) from exc

            conn.execute(
                "UPDATE approvals SET status='approved',reviewer=%s,reviewed_at=now() WHERE id=%s",
                (p.subject,approval_id),
            )
            audit(conn,p.subject,p.tenant,'approval_decided',{
                'id':str(approval_id),
                'approved':True,
                'executed':execution['executed'],
                'action':execution['action'],
            })
            if execution['executed']:
                audit(conn,p.subject,p.tenant,'knowledge_base_deleted',{
                    'approval_id':str(approval_id),
                    'scope':execution['action'],
                    'documents_deleted':execution['documents_deleted'],
                    'document_ids':execution['document_ids'],
                    'blob_errors':execution.get('blob_errors',[]),
                })

    return {'status':'approved',**execution}

@app.get('/api/admin/guardrails')
def guardrail_metrics(p:Principal=Depends(principal)):
    if not p.admin: raise HTTPException(403,'Admin only')
    with connection() as conn:
        rows=conn.execute("""SELECT action,count(*) AS total FROM audit_events
            WHERE tenant_id=%s AND action IN ('guardrail_input_blocked','guardrail_output_blocked')
            GROUP BY action ORDER BY action""",(p.tenant,)).fetchall()
    return {'events':rows,'mode':'deterministic_demo','managed_bedrock_guardrails':False}


# Serve the built React app (frontend/dist) from the same origin as the API.
# In development, run the Vite dev server instead; it proxies /api and /health here.
@app.get('/{path:path}',include_in_schema=False)
def spa(path:str):
    if path in ('api','health','openapi.json') or path.startswith(('api/','health/')):
        raise HTTPException(404,'Not found')
    index=FRONTEND_DIST/'index.html'
    if not index.is_file():
        raise HTTPException(503,'Frontend is not built. Run "npm install && npm run build" in frontend/.')
    if path:
        candidate=(FRONTEND_DIST/path).resolve()
        if candidate.is_relative_to(FRONTEND_DIST) and candidate.is_file():
            return FileResponse(candidate)
    return FileResponse(index)