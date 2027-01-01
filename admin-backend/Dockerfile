FROM golang:1.27-alpine AS build
WORKDIR /src
COPY server/ ./server/
COPY admin-backend/ ./admin-backend/
RUN cd admin-backend && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/fieldmap-admin .

FROM alpine:3.22
RUN apk add --no-cache ca-certificates
WORKDIR /app
COPY --from=build /out/fieldmap-admin /app/fieldmap-admin
ENV PORT=8082
ENV DATABASE_PATH=/app/data/fieldmap.sqlite
EXPOSE 8082
ENTRYPOINT ["/app/fieldmap-admin"]
