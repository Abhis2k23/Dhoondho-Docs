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
          cache: "npm"

      - name: Install dependencies
        run: npm ci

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
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Authenticate to Google Cloud
        uses: google-github-actions/auth@v2
        with:
          workload_identity_provider: \${{ secrets.GCP_WORKLOAD_IDENTITY_PROVIDER }}
          service_account: \${{ secrets.GCP_SERVICE_ACCOUNT }}

      - name: Set up Cloud SDK
        uses: google-github-actions/setup-gcloud@v2

      - name: Deploy container from source to Cloud Run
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
        run: |
          URL=$(gcloud run services describe "\${{ env.SERVICE_NAME }}" --region "\${{ env.REGION }}" --format="value(status.url)")
          echo "Verifying $URL/api/health"
          curl --fail --silent --show-error --retry 3 --retry-delay 5 "$URL/api/health"
`;

export const DOCKERFILE_CONTENT = `FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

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
