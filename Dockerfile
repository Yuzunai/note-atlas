FROM node:22-alpine AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html src.js style.css ./
RUN npm run build

FROM node:22-alpine AS admin
WORKDIR /admin
COPY admin/package.json admin/package-lock.json ./
RUN npm ci
COPY admin/index.html admin/src.js admin/style.css admin/vite.config.js ./
RUN npm run build

FROM golang:1.27-alpine AS backend
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/*.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/fieldmap .

FROM alpine:3.22
RUN apk add --no-cache ca-certificates
WORKDIR /app
COPY --from=backend /out/fieldmap /app/fieldmap
COPY --from=frontend /app/dist /app/dist
COPY --from=admin /admin/dist /app/admin-dist
ENV PORT=8080
ENV DATABASE_PATH=/app/data/fieldmap.sqlite
ENV ADMIN_STATIC_DIR=/app/admin-dist
EXPOSE 8080
ENTRYPOINT ["/app/fieldmap"]
