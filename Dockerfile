FROM public.ecr.aws/docker/library/node:20-alpine AS web
WORKDIR /w
COPY frontend/package.json ./
RUN npm install --no-audit --no-fund
COPY frontend ./
RUN npm run build

FROM public.ecr.aws/docker/library/python:3.12-slim
WORKDIR /srv
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd -r app
COPY backend/app app
COPY --from=web /w/dist static
ENV STATIC_DIR=/srv/static PYTHONUNBUFFERED=1
USER app
EXPOSE 8000
HEALTHCHECK CMD python -c "import urllib.request as u;u.urlopen('http://127.0.0.1:8000/api/health')"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
