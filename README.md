# Enterprise Agentic RAG & Governance Platform

## Backend setup

Create a virtual environment:

    uv venv

Activate it (Windows):

    .venv\Scripts\activate

Or on macOS/Linux:

    source .venv/bin/activate

Set up environment variables:

    Copy .env.example to .env and fill in the values and API keys.

Initialize the database:

    python scripts/init_db.py

Run the API server:

    uvicorn app.main:app --reload

API docs: http://127.0.0.1:8000/api/docs

## Frontend setup

The React + HeroUI frontend lives in `frontend/`.

Install dependencies:

    cd frontend
    npm install

### Development

Run the Vite dev server:

    npm run dev

Open http://localhost:5173. Vite proxies `/api` and `/health` requests to the FastAPI server on port 8000, so keep both processes running.

### Production build (served by FastAPI)

Build the static bundle:

    npm run build

This creates `frontend/dist`. When it exists, FastAPI serves it from the same origin on port 8000 (including SPA route fallback), so only the backend server needs to run:

    uvicorn app.main:app --host 0.0.0.0 --port 8000

## CI/CD deployment (GitHub Actions -> Azure Container Registry -> Azure VM)

The pipeline in `.github/workflows/ci-cd.yml` runs on every push to `main`:

1. **CI** (GitHub-hosted): builds the React frontend, installs backend dependencies, runs Python compile/ruff checks, and runs offline smoke tests (`test/test_ci_smoke.py`).
2. **Build & Push**: builds the multi-stage `Dockerfile` and pushes the image to Azure Container Registry (`enterpriseragacr2026.azurecr.io/enterprise-rag:<commit-sha>` and `:latest`). Authentication uses GitHub OIDC (no Azure client secret stored in GitHub).
3. **Deploy** (self-hosted runner on the Azure VM `enterprise-rag-vm`): pulls the exact commit image, replaces the `enterprise-rag` Docker container, and verifies `/health`. If the new container fails, `scripts/deploy.sh` rolls back to the previous image.

### Production

- App URL: http://172.198.77.164/
- Health check: http://172.198.77.164/health
- Azure resources (resource group `rg-enterprise-rag`, region `indiasouthcentral`):
  - ACR: `enterpriseragacr2026` (Basic)
  - VM: `enterprise-rag-vm` (Standard_B2s, Ubuntu 24.04, Docker + GitHub self-hosted runner)
- The production environment file lives on the VM at `/opt/enterprise-rag/.env` (`chmod 600`) and is **not** committed to git. Update it on the VM and re-run the deploy job (or `docker restart enterprise-rag`) after changing secrets.
- Required GitHub repository configuration (already set up):
  - Secrets: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`
  - Variables: `ACR_NAME`, `ACR_LOGIN_SERVER`

### Docker local build

    docker build -t enterprise-rag:local .
    docker run --rm -p 8000:8000 --env-file .env enterprise-rag:local
