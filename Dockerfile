FROM node:22-alpine AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html src.js dialogs.js style.css ./
COPY app/ ./app/
COPY public/ ./public/
RUN npm run build

FROM golang:1.27-alpine AS backend
WORKDIR /src
COPY server/ ./server/
COPY backend/ ./backend/
RUN cd backend && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/fieldmap .

FROM alpine:3.22
RUN apk add --no-cache ca-certificates
WORKDIR /app
COPY --from=backend /out/fieldmap /app/fieldmap
COPY --from=frontend /app/dist /app/dist
ENV PORT=8080
ENV DATABASE_PATH=/app/data/fieldmap.sqlite
EXPOSE 8080
ENTRYPOINT ["/app/fieldmap"]
