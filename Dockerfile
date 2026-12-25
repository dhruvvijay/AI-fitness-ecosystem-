FROM node:24-bookworm-slim AS ui
WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build && npm run portable

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app/backend
COPY backend/requirements.lock .
RUN pip install --no-cache-dir -r requirements.lock && useradd --create-home pulse
COPY --chown=pulse:pulse backend/ ./
COPY --from=ui --chown=pulse:pulse /ui/dist/ /app/frontend/dist/
USER pulse
CMD ["python","managed.py"]
