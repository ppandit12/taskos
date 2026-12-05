# TaskOS all-in-one image: API + dashboard + CLI. Harbor and the validation containers run on the
# host's Docker daemon through the mounted socket (see docker-compose.yml).

FROM node:20-slim AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates curl gnupg \
 && install -m 0755 -d /etc/apt/keyrings \
 && curl -fsSL https://download.docker.com/linux/debian/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg \
 && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/debian bookworm stable" > /etc/apt/sources.list.d/docker.list \
 && apt-get update && apt-get install -y --no-install-recommends docker-ce-cli docker-buildx-plugin docker-compose-plugin \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY pyproject.toml README.md ./
COPY backend/ backend/
COPY fixtures/ fixtures/
COPY demo/ demo/
RUN pip install --no-cache-dir -e .
COPY --from=ui /ui/dist frontend/dist
ENV PYTHONUNBUFFERED=1
EXPOSE 8765
CMD ["python", "-m", "backend", "ui", "--host", "0.0.0.0", "--no-open"]
