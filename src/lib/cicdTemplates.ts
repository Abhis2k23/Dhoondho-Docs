export const GITHUB_WORKFLOW_YAML = `name: CI/CD — Build & Deploy to Cloud Run

on:
  push:
    branches: ["main"]
  pull_request:
    branches: ["main"]

permissions:
  contents: read
  id-token: write

env:
  SERVICE_NAME: dhoondo-docs
  REGION: asia-east1

jobs:
  ci:
    name: Typecheck & Build
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js 22
        uses: actions/setup-node@v4
        with:
          node-version: "22"

      - name: Install dependencies
        run: |
          if [ -f package-lock.json ]; then
            npm ci
          else
            npm install --no-audit --no-fund
          fi

      - name: Typecheck
        run: npm run lint

      - name: Build client and server
        run: npm run build

  deploy:
    name: Deploy to Cloud Run
    needs: ci
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    steps:
      - name: Check Cloud Run deployment secrets
        id: gcp_check
        env:
          WIF_PROVIDER: \${{ secrets.GCP_WORKLOAD_IDENTITY_PROVIDER }}
          SA_EMAIL: \${{ secrets.GCP_SERVICE_ACCOUNT }}
        run: |
          if [ -n "$WIF_PROVIDER" ] && [ -n "$SA_EMAIL" ]; then
            echo "configured=true" >> "$GITHUB_OUTPUT"
          else
            echo "configured=false" >> "$GITHUB_OUTPUT"
            echo "### Cloud Run deploy skipped" >> "$GITHUB_STEP_SUMMARY"
            echo "Add \\\`GCP_WORKLOAD_IDENTITY_PROVIDER\\\` and \\\`GCP_SERVICE_ACCOUNT\\\` in repository **Settings > Secrets and variables > Actions** to enable automatic Cloud Run deployments." >> "$GITHUB_STEP_SUMMARY"
          fi

      - name: Checkout repository
        if: steps.gcp_check.outputs.configured == 'true'
        uses: actions/checkout@v4

      - name: Authenticate to Google Cloud
        if: steps.gcp_check.outputs.configured == 'true'
        uses: google-github-actions/auth@v2
        with:
          workload_identity_provider: \${{ secrets.GCP_WORKLOAD_IDENTITY_PROVIDER }}
          service_account: \${{ secrets.GCP_SERVICE_ACCOUNT }}

      - name: Set up Cloud SDK
        if: steps.gcp_check.outputs.configured == 'true'
        uses: google-github-actions/setup-gcloud@v2

      - name: Deploy container from source to Cloud Run
        if: steps.gcp_check.outputs.configured == 'true'
        run: |
          gcloud run deploy "\${{ env.SERVICE_NAME }}" \\
            --source . \\
            --region "\${{ env.REGION }}" \\
            --platform managed \\
            --allow-unauthenticated \\
            --port 3000 \\
            --set-secrets "GEMINI_API_KEY=GEMINI_API_KEY:latest" \\
            --set-env-vars "NODE_ENV=production"

      - name: Smoke test deployed health endpoint
        if: steps.gcp_check.outputs.configured == 'true'
        run: |
          URL=$(gcloud run services describe "\${{ env.SERVICE_NAME }}" --region "\${{ env.REGION }}" --format="value(status.url)")
          echo "Verifying $URL/api/health"
          curl --fail --silent --show-error --retry 3 --retry-delay 5 "$URL/api/health"
`;

export const DOCKERFILE_CONTENT = `FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi

COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev --no-audit --no-fund; fi && npm cache clean --force

COPY --from=builder /app/dist ./dist

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \\
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "dist/server.js"]
`;

export const ENV_EXAMPLE_CONTENT = `# Server-side Gemini API key (configured in Settings > Secrets or Cloud Secret Manager)
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"

# Public URL where the app is hosted
APP_URL="https://your-service-url.run.app"

# Server port (Cloud Run defaults to 8080 or configured --port 3000)
PORT=3000
`;
