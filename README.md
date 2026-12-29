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

The pipeline in `.github/workflows/ci-cd.yml` implements the architecture in
`docs/CI-CD Deployment Architecture.png`:

1. **CI** (GitHub-hosted, runs on every push/PR): builds the React frontend, installs backend dependencies, runs Python compile/ruff checks, and runs offline smoke tests (`test/test_ci_smoke.py`).
2. **Build & Push**: builds the multi-stage `Dockerfile` and pushes the image to Azure Container Registry (`enterpriseragacr2026.azurecr.io/enterprise-rag:<commit-sha>` and `:latest`). Authentication uses GitHub OIDC (no Azure client secret stored in GitHub).
3. **Deploy** (self-hosted runner on the Azure VM `enterprise-rag-vm`): pulls the exact commit image, replaces the `enterprise-rag` Docker container, and verifies `/health`. If the new container fails, `scripts/deploy.sh` rolls back to the previous image.

This pipeline was provisioned and verified end-to-end on the Azure VM (CI, ACR
image push, container deployment, SSE chat and `/health` all passed).

### Current status: Azure VM paused (deallocated)

The Azure VM is **deallocated** to avoid using Azure credits while the project is
not being actively deployed. The VM, ACR, self-hosted runner registration, OIDC
configuration, and workflow remain in place and are ready to re-enable.

- **CI still runs** on every push to `main`.
- **Azure Build & Push and Deploy are skipped** while the repository variable
  `DEPLOY_ENABLED` is `false` (its current value), so pushes stay green without
  starting any Azure compute.
- Once the VM is started again, the same static public IP and runner return.

### Re-enabling deployment

1. Start the VM (deallocation stopped compute billing; disks/IP/ACR remain):
   ```bash
   az vm start -g rg-enterprise-rag -n enterprise-rag-vm
   ```
   The self-hosted runner systemd service starts automatically. If your public
   IP changed, update the SSH rule in NSG `enterprise-rag-vmNSG` to your new
   `/<32>` address before connecting over SSH.
2. Enable Azure delivery in GitHub (either set the variable permanently or run
   the workflow manually with the `deploy` input checked):
   ```bash
   gh variable set DEPLOY_ENABLED --body true \
     --repo feelthevenom/Enterprise-Agentic-RAG-and-Governance-Platform
   ```
3. Push to `main` (or **Actions -> CI/CD - Enterprise Agentic RAG on Azure ->
   Run workflow -> deploy: true**). To pause again, run
   `az vm deallocate -g rg-enterprise-rag -n enterprise-rag-vm` and set
   `DEPLOY_ENABLED` back to `false`.

### Production when VM is running

- App URL: http://172.198.77.164/
- Health check: http://172.198.77.164/health
- Azure resources (resource group `rg-enterprise-rag`, region `indiasouthcentral`):
  - ACR: `enterpriseragacr2026` (Basic)
  - VM: `enterprise-rag-vm` (Standard_B2s, Ubuntu 24.04, Docker + GitHub self-hosted runner)
- The production environment file lives on the VM at `/opt/enterprise-rag/.env` (`chmod 600`, not committed to git). Update it on the VM and re-run the deploy job (or `docker restart enterprise-rag`) after changing secrets.
- GitHub repository configuration (already set up):
  - Secrets: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`
  - Variables: `ACR_NAME`, `ACR_LOGIN_SERVER`, `DEPLOY_ENABLED`
- The application currently uses the demo principal (`app/demo_context.py`, admin by default); add authentication/HTTPS before exposing it to the public internet. Restrict port 80 in the NSG or use the VM only for demos.

### Docker local build

    docker build -t enterprise-rag:local .
    docker run --rm -p 8000:8000 -v "${PWD}/.env:/app/.env:ro" enterprise-rag:local
