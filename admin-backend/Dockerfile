FROM golang:1.27-alpine AS build
WORKDIR /src
COPY server/ ./server/
COPY admin-backend/ ./admin-backend/
RUN cd admin-backend && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/note-atlas-admin .

FROM alpine:3.22
RUN apk add --no-cache ca-certificates
WORKDIR /app
COPY --from=build /out/note-atlas-admin /app/note-atlas-admin
ENV PORT=8082
EXPOSE 8082
ENTRYPOINT ["/app/note-atlas-admin"]
